import { atom, read, update } from 'claude-code'
import type { CommandInfo, EngineInterface, Register, Timer } from 'claude-code'

import type { Match } from '../types'
import { hasHangul, toKeys } from './keys'
import { findCommands } from './match'
import { matchTwins, skillFile, twinsOf } from './twins'
import type { Twin } from './twins'

const MAX_ROWS = 5
const POLL_MS = 80
const IDLE_MS = 60_000

const matches = atom({ plugin: 'hanguel-fix', key: 'matches' } as const, [] as Match[])

let latest = 0
let isShowing = false
let watcher: Timer | undefined
let isReading = false
let lastText = ''
let idleMs = 0
/** 앱이 채우기를 거절한 글. 같은 글로 되풀이하지 않는다. */
let refused = ''
/** 앱이 불러온 한글 항목. `/`를 칠 때마다 새로 읽는다. */
let twins: Twin[] | undefined
/** 그중 지금 앱의 `/` 목록에 띄운 것. */
let listed = new Map<string, Twin>()

/**
 * 입력창을 앱이 그리는지(데스크톱). 터미널은 자체 목록과 방향키가 그대로 된다. 변수에 적어 두면
 * 플러그인이 새로 로드될 때 지워져, 앱이 다시 그릴 때까지 추천이 뜨지 않는다. 그래서 매번 묻는다.
 */
const isInApp = async ($: EngineInterface): Promise<boolean> =>
  (await $.session.surfaces()).some(surface => surface !== 'terminal')

const prefixOf = ($: EngineInterface): string => `${$.plugin.name}:`

/** `hanguel-fix:ㅕㄴㅁㅎㄷ·usage` → `ㅕㄴㅁㅎㄷ·usage` */
const labelOf = ($: EngineInterface, word: string): string =>
  word.startsWith(prefixOf($)) ? word.slice(prefixOf($).length) : word

/** 앱 목록에서 고른 글이면 그 항목. 앱은 한글 이름 대신 영문 별명(폴더 이름)을 넣는다. */
const chosenTwin = ($: EngineInterface, word: string, known: readonly Twin[]): Twin | undefined => {
  const chosen = labelOf($, word)
  return known.find(({ label, folder }) => label === chosen || (folder === chosen && word !== chosen))
}

const isOurs = ($: EngineInterface, word: string): boolean => hasHangul(word) || word.startsWith(prefixOf($))

/** 이 플러그인이 만든 한글 항목을 뺀 진짜 명령어들. */
const listCommands = async ($: EngineInterface): Promise<CommandInfo[]> =>
  (await $.command.list()).filter(({ name }) => !name.startsWith(prefixOf($)))

/** 앱이 실제로 불러온 항목만. 없으면(설치 직후 등) 입력창 위에 직접 띄운다. */
const loadTwins = async ($: EngineInterface): Promise<Twin[]> => {
  const all = await $.command.list()
  const loaded = new Set(all.map(({ name }) => name))

  return twinsOf(all.filter(({ name }) => !name.startsWith(prefixOf($)))).filter(({ label }) =>
    loaded.has(prefixOf($) + label),
  )
}

/** 앱의 `/` 목록에 이 항목들만 띄운다. 영어로 칠 때는 하나도 띄우지 않는다. */
const list = ($: EngineInterface, rows: readonly Twin[]) => {
  if (rows.length === listed.size && rows.every(({ label }) => listed.has(label))) return
  listed = new Map(rows.map(twin => [twin.label, twin]))
  $.ui.invalidate('command.describe')
}

/**
 * 아직 없는 한글 항목을 스킬 파일로 만들어 둔다. 다음 대화부터 앱이 불러온다. 바로 다시 읽게
 * 할 수도 있지만(`/reload-skills`), 그러면 대화창에 실행한 흔적이 남는다.
 */
const writeTwins = async ($: EngineInterface): Promise<void> => {
  const root = `${$.plugin.root}/skills`

  try {
    const have = new Set((await $.fs.exists(root)) ? (await $.fs.list(root)).map(({ name }) => name) : [])
    const missing = twinsOf(await listCommands($)).filter(({ folder }) => !have.has(folder))
    await Promise.all(missing.map(twin => $.fs.write(`${root}/${twin.folder}/SKILL.md`, skillFile(twin))))
  } catch (error) {
    // 만들지 못해도 입력창 위 추천은 그대로 뜬다.
    $.ui.log(`한글 항목을 만들지 못했어요: ${String(error)}`)
  }
}

const show = async ($: EngineInterface, rows: Match[]) => {
  if (rows.length === 0 && !isShowing) return
  isShowing = rows.length > 0
  await update($, matches, () => rows)
}

/** 입력창 전체가 한글로 친 명령어 하나일 때만 추천을 띄운다. */
const suggest = async ($: EngineInterface, text: string) => {
  const turn = ++latest
  const word = /^\/(\S+)$/.exec(text)?.[1]

  if (word === undefined || !hasHangul(word) || !(await isInApp($))) {
    list($, [])
    return show($, [])
  }

  const known = (twins ??= await loadTwins($))
  const commands = await listCommands($)
  // 그 사이 더 입력했으면 늦게 온 결과는 버린다.
  if (turn !== latest) return

  const rows = matchTwins(word, known)
  list($, rows)

  // 앱 목록에 띄울 게 없을 때(오타 등)만 입력창 위에 직접 띄운다.
  const near = rows.length > 0 ? [] : findCommands(toKeys(word), commands, MAX_ROWS).commands
  await show($, near.map(({ name, description }) => ({ name, description })))
}

/**
 * 앱 목록에서 고른 항목(`/hanguel-fix:usage-1cro14s `)을 진짜 명령어로 바꾼다. 스페이스
 * (`/ㅕㄴ `)는 맨 위를, 숫자(`/ㅕㄴ2`)는 그 번호를 고른다.
 */
const pick = async ($: EngineInterface, text: string): Promise<string | undefined> => {
  if (!text.startsWith('/') || !isOurs($, text.slice(1)) || !(await isInApp($))) return undefined

  const known = (twins ??= await loadTwins($))
  const [, chosen = '', rest = ' '] = /^\/(\S+)(\s[\s\S]*)?$/.exec(text) ?? []
  const twin = chosenTwin($, chosen, known)
  if (twin !== undefined) return `/${twin.name}${rest}`

  const [, word, key] = /^\/(\S*[^\s\d])([1-9]|\s)$/.exec(text) ?? []
  if (word === undefined || !hasHangul(word)) return undefined

  const rows = matchTwins(word, known)
  const commands = rows.length > 0 ? rows : findCommands(toKeys(word), await listCommands($), MAX_ROWS).commands
  const name = commands[(Number(key) || 1) - 1]?.name

  return name === undefined ? undefined : `/${name} `
}

const stopWatching = () => {
  watcher?.cancel()
  watcher = undefined
  twins = undefined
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
  list($, [])
  await show($, [])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    $.clock.after(1, () => writeTwins($))

    return started
  })

  on('command.describe', { command: /^hanguel-fix:/ }, async ($, e, next) => {
    const below = await next(e)
    const twin = listed.get(labelOf($, e.command))

    return { ...below, description: twin?.description ?? below.description, isHidden: twin === undefined }
  })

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
    const rows = findCommands(typed, await listCommands($), MAX_ROWS).commands.map(command => ({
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

    if (word === undefined || !isOurs($, word) || e.attachments?.length) return next(e)

    const all = await listCommands($)
    // 앱 목록에서 고르자마자, 바꾸기 전에 보냈을 수 있다.
    const twin = chosenTwin($, word, twinsOf(all))
    if (twin === undefined && (e.command || !hasHangul(word))) return next(e)

    const typed = toKeys(word)
    const { commands, isGuess } = twin ? { commands: [twin], isGuess: false } : findCommands(typed, all, 1)
    const name = commands[0]?.name
    const args = rest.trim()
    const isExact = twin !== undefined || name?.toLowerCase() === typed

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
