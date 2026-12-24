import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Match } from '../types'
import { hasHangul, toKeys } from './keys'
import { findCommands } from './match'

const MAX_ROWS = 5
const POLL_MS = 120
const IDLE_MS = 60_000
/** 이름을 다 치고 이만큼 멈추면 영어로 바꿔 둔다. */
const PAUSE_MS = 600

const matches = atom({ plugin: 'hanguel-fix', key: 'matches' } as const, [] as Match[])

let latest = 0
let isShowing = false
let watcher: Timer | undefined
let isReading = false
let lastText = ''
let idleMs = 0
/** 앱이 채우기를 거절한 글. 같은 글로 되풀이하지 않는다. */
let refused = ''
/** 저절로 바꾼 명령어와, 그 전에 한글로 친 글. */
let swapped: { word: string; name: string } | undefined

/**
 * 입력창을 앱이 그리는지(데스크톱). 터미널은 자체 목록과 방향키가 그대로 된다. 변수에 적어 두면
 * 플러그인이 새로 로드될 때 지워져, 앱이 다시 그릴 때까지 추천이 뜨지 않는다. 그래서 매번 묻는다.
 */
const isInApp = async ($: EngineInterface): Promise<boolean> =>
  (await $.session.surfaces()).some(surface => surface !== 'terminal')

/** 저절로 바뀐 뒤 이어 친 한글(`/usage-ㅊㄱ`)을 처음부터 친 것(`ㅕㄴㅁㅎㄷ-ㅊㄱ`)으로 되돌려 읽는다. */
const restore = (word: string): string => {
  if (swapped === undefined || !word.startsWith(swapped.name)) return word

  const more = word.slice(swapped.name.length)
  if (!hasHangul(more)) return word

  // 조합하던 마지막 글자가 바뀐 글 뒤에 한 번 더 남을 수 있다.
  return swapped.word.endsWith(more) ? swapped.word : swapped.word + more
}

const show = async ($: EngineInterface, rows: Match[]) => {
  if (rows.length === 0 && !isShowing) return
  isShowing = rows.length > 0
  await update($, matches, () => rows)
}

/** 입력창 전체가 한글로 친 명령어 하나일 때만 추천을 바꿔 띄운다. */
const suggest = async ($: EngineInterface, text: string) => {
  const turn = ++latest
  const word = /^\/(\S+)$/.exec(text.trimEnd())?.[1]

  if (word === undefined || !hasHangul(word)) return show($, [])

  const { commands } = findCommands(toKeys(restore(word)), await $.command.list(), MAX_ROWS)
  // 그 사이 더 입력했으면 늦게 온 결과는 버린다.
  if (turn !== latest) return

  await show($, commands.map(({ name, description }) => ({ name, description })))
}

/**
 * 스페이스(`/ㅕㄴ `)는 맨 위 추천을, 숫자(`/ㅕㄴ2`)는 그 번호를 고른다. 보내기 전에
 * 입력창의 글을 바꿔 두면, 앱이 영어로 친 명령어와 똑같이 처리한다.
 */
const pick = async ($: EngineInterface, text: string): Promise<string | undefined> => {
  const [, word, key] = /^\/(\S*[^\s\d])([1-9]|\s)$/.exec(text) ?? []
  if (word === undefined || !hasHangul(word) || !(await isInApp($))) return undefined

  const { commands } = findCommands(toKeys(restore(word)), await $.command.list(), MAX_ROWS)
  const name = commands[(Number(key) || 1) - 1]?.name

  return name === undefined ? undefined : `/${name} `
}

/**
 * 명령어 이름을 처음부터 끝까지 친 채 잠깐 멈추면 영어로 바꿔 둔다. 그래야 Enter를 눌렀을 때
 * 앱이 영어로 친 명령어로 받는다. 덜 쳤으면 추천을 띄워 둔 채 고르기를 기다린다.
 */
const swap = async ($: EngineInterface, text: string) => {
  const word = /^\/(\S+)$/.exec(text)?.[1]
  if (word === undefined || !hasHangul(word)) return

  const original = restore(word)
  const typed = toKeys(original)
  const name = findCommands(typed, await $.command.list(), 1).commands[0]?.name
  if (name?.toLowerCase() !== typed) return

  // 그 사이 더 쳤거나 보냈으면 건드리지 않는다.
  const now = await $.prompt.read()
  if (watcher === undefined || now.text !== text) return

  latest++
  swapped = { word: original, name }
  lastText = `/${name}`
  await show($, [])
  await $.prompt.fill({ text: lastText })
}

const stopWatching = () => {
  watcher?.cancel()
  watcher = undefined
}

const poll = async ($: EngineInterface) => {
  if (isReading) return
  isReading = true

  try {
    const { text } = await $.prompt.read()
    // 읽는 사이에 보냈거나 골랐으면 그만둔다.
    if (watcher === undefined) return

    // `prompt.edit`에서 바꾼 글을 앱이 쓰지 않았을 수 있어, 이미 본 글이어도 다시 본다.
    if (text !== refused) refused = ''
    const picked = text === refused ? undefined : await pick($, text)
    if (picked !== undefined) {
      if (watcher === undefined) return
      await hide($)
      const { isFilled } = await $.prompt.fill({ text: picked })
      if (!isFilled) refused = text
      return
    }

    if (text === lastText) {
      idleMs += POLL_MS
      if (idleMs >= IDLE_MS) stopWatching()
      if (idleMs === PAUSE_MS) await swap($, text)
      return
    }

    lastText = text
    idleMs = 0
    if (!text.startsWith('/')) stopWatching()

    await suggest($, text)
  } finally {
    isReading = false
  }
}

/**
 * 앱은 한글을 조합하는 동안 `prompt.edit`를 보내지 않는다. 그래서 맨 앞에 `/`가
 * 들어오면, 지워지거나 보낼 때까지만 입력창을 직접 읽는다.
 */
const watch = async ($: EngineInterface, text: string) => {
  if (swapped !== undefined && !text.startsWith(`/${swapped.name}`)) swapped = undefined
  lastText = text
  idleMs = 0

  if (!text.startsWith('/') || !(await isInApp($))) return stopWatching()

  watcher ??= $.clock.every(POLL_MS, () => {
    void poll($)
  })
}

const hide = async ($: EngineInterface) => {
  latest++
  stopWatching()
  await show($, [])
}

export const register: Register = on => {
  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)

    const picked = await pick($, box.text)
    if (picked !== undefined) {
      await hide($)
      await watch($, box.text)

      return { text: picked, cursor: picked.length }
    }

    await watch($, box.text)
    void suggest($, box.text)

    return box
  })

  on('prompt.change', async ($, e, next) => {
    await watch($, e.text)
    void suggest($, e.text)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'terminal') return next(e)

    const rows = await read($, matches)
    if (rows.length === 0 || e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" gap="xs">
        {rows.map(({ name, description }, index) => (
          <Box key={`row-${name}`} gap="sm">
            <Text dimColor={index > 0} bold={index === 0}>
              {index === 0 ? 'Enter · 스페이스' : String(index + 1)}
            </Text>
            <Button
              key={name}
              label={`/${name}`}
              dimColor={index > 0}
              onPress={async () => {
                await $.prompt.fill({ text: `/${name}` })
                await hide($)
              }}
            />
            <Text dimColor wrap="truncate">
              {description}
            </Text>
          </Box>
        ))}
      </Box>
    )
  })

  // 터미널: 원래 목록에 바로 섞어 띄운다. 메시지 맨 앞의 슬래시만 본다.
  on('prompt.autocomplete', { token: /^\// }, async ($, e, next) => {
    const below = await next(e)

    if (e.start !== 0 || !hasHangul(e.token)) return below

    const typed = toKeys(e.token.slice(1))
    const rows = findCommands(typed, await $.command.list(), MAX_ROWS).commands.map(command => ({
      text: `/${command.name}`,
      label: `/${command.name}`,
      description: `${e.token} → ${typed} · ${command.description}`,
    }))

    return { suggestions: [...rows, ...below.suggestions] }
  })

  // Enter: 앱에서는 맨 위 추천을 채우고, 터미널에서는 바로 실행한다. 모델에는 보내지 않는다.
  // 앱은 입력창에서 직접 받은 명령어에만 자기 화면(`/usage`의 사용량 카드)을 띄운다. 플러그인이
  // 실행하면 글자만 나오므로, 채워 두고 다음 Enter를 앱이 받게 한다.
  on('prompt.submit', async ($, e, next) => {
    const [, word, rest = ''] = /^\/(\S+)([\s\S]*)$/.exec(e.text) ?? []

    if (word === undefined || !hasHangul(word) || e.command || e.attachments?.length) return next(e)

    const typed = toKeys(restore(word))
    const { commands, isGuess } = findCommands(typed, await $.command.list(), 1)
    const name = commands[0]?.name
    const args = rest.trim()
    const isExact = name?.toLowerCase() === typed

    // 뒤에 말이 이어지면 이름이 정확할 때만 명령어로 본다.
    if (name === undefined || (args !== '' && !isExact)) return next(e)

    await hide($)
    const text = args === '' ? `/${name}` : `/${name} ${args}`

    // 오타로 짐작한 것과, 덜 친 `/clear`(대화를 비운다)는 어디서든 채우기만 한다.
    const isRisky = isGuess || (name === 'clear' && !isExact)

    if (isRisky || (await isInApp($))) {
      const { isFilled } = await $.prompt.fill({ text })

      if (isFilled) return { drop: `정상이에요. ${text} 로 바꿔 두었으니 Enter를 한 번 더 눌러 주세요.` }
      if (isRisky) return { drop: `혹시 ${text} 인가요?` }
    }

    // 이 훅이 끝나야 명령어를 실행할 수 있다.
    $.clock.after(1, async () => {
      try {
        await $.command.run({ command: name, args })
      } catch {
        await $.prompt.fill({ text })
      }
    })

    return { drop: `정상이에요. ${text} 로 바꿔 실행했어요.` }
  })
}
