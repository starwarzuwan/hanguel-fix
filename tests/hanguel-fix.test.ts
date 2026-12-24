import { describe, expect, mock, test } from 'claude-code/testing'

import { toKeys } from '../hooks/keys'

const COMMANDS = ['clear', 'usage-credits', 'usage', 'code-review', 'compact', 'superpowers:brainstorming'].map(name => ({
  name,
  description: name,
  source: 'builtin' as const,
}))

// 테스트용 `$` 타입에는 autocomplete와 edit가 빠져 있다(실행은 된다).
type Row = { text: string }
type Typed = {
  change: (e: object) => Promise<unknown>
  edit: (e: object) => Promise<{ text: string; cursor: number }>
  autocomplete: (e: { text: string; cursor: number; token: string; start: number }) => Promise<{ suggestions: Row[] }>
}

describe('자판 변환', () => {
  test('한글을 영문 키로 쪼갠다', () => {
    expect(toKeys('칟ㅁㄱ')).toBe('clear')
    expect(toKeys('ㅕㄴㅁㅎㄷ')).toBe('usage')
    expect(toKeys('챙ㄷ-ㄱㄷ퍋ㅈ')).toBe('code-review')
    expect(toKeys('ㅘㄳ뷁')).toBe('hkrtqnpfr')
  })
})

describe('추천 목록', () => {
  const cases: [string, number, string[]][] = [
    ['/ㅕㄴ', 0, ['/usage', '/usage-credits']],
    ['/칟ㅁㄱ', 0, ['/clear']],
    ['/챙ㄷ-ㄱㄷ퍋ㅈ', 0, ['/code-review']],
    ['/챙ㄷ-ㄱ댶ㄷㅈ', 0, ['/code-review']], // 오타: code-reovew
    ['/ㅠㄱ먀', 0, ['/superpowers:brainstorming']],
    ['/파일', 0, []],
    ['/usage', 0, []],
    ['/ㅕㄴㅁㅎㄷ', 3, []], // 문장 중간
  ]

  for (const [token, start, expected] of cases) {
    test(`${token} (${start}번째 글자)`, async ($, on) => {
      on('command.list', () => ({ value: COMMANDS }))
      on('prompt.autocomplete', () => ({ suggestions: [] }))
      const text = '가'.repeat(start) + token
      const { suggestions } = await ($.prompt as unknown as Typed).autocomplete({ text, cursor: text.length, token, start })
      expect(suggestions.map(row => row.text)).toEqual(expected)
    })
  }
})

describe('Enter', () => {
  const submit = { wait: false, origin: { kind: 'composer' } } as const
  type Got = { ran?: string; filled?: string; sent?: string }
  const terminal: [string, Got][] = [
    ['/ㅕㄴ', { ran: 'usage|' }],
    ['/칟ㅁㄱ', { ran: 'clear|' }],
    ['/챙ㄷ-ㄱㄷ퍋ㅈ 이거 봐줘', { ran: 'code-review|이거 봐줘' }],
    ['/챙ㄷ-ㄱ댶ㄷㅈ', { filled: '/code-review' }], // 오타는 채우기만
    ['/칟', { filled: '/clear' }], // 덜 친 clear는 채우기만
    ['안녕하세요', { sent: '안녕하세요' }],
    ['오늘 /ㅕㄴㅁㅎㄷ 알려줘', { sent: '오늘 /ㅕㄴㅁㅎㄷ 알려줘' }],
    ['/ㅕㄴ 알려줘', { sent: '/ㅕㄴ 알려줘' }],
    ['/파일 열어줘', { sent: '/파일 열어줘' }],
  ]
  // 앱은 `/usage`를 직접 받아야 사용량 카드를 띄운다. 그래서 실행하지 않고 채우기만 한다.
  const desktop: [string, Got][] = [
    ['/ㅕㄴ', { filled: '/usage' }],
    ['/ㅕㄴㅁㅎㄷ', { filled: '/usage' }],
    ['/챙ㄷ-ㄱㄷ퍋ㅈ 이거 봐줘', { filled: '/code-review 이거 봐줘' }],
    ['/칟', { filled: '/clear' }],
    ['/usage', { sent: '/usage' }],
    ['/파일 열어줘', { sent: '/파일 열어줘' }],
  ]
  const cases = [
    ...terminal.map(([text, expected]) => ({ surface: 'terminal' as const, text, expected, isFilled: true })),
    ...desktop.map(([text, expected]) => ({ surface: 'desktop' as const, text, expected, isFilled: true })),
    // 앱이 채우기를 거절하면 실행이라도 한다. 덜 친 clear는 그래도 실행하지 않는다.
    { surface: 'desktop' as const, text: '/ㅕㄴ', expected: { filled: '/usage', ran: 'usage|' }, isFilled: false },
    { surface: 'desktop' as const, text: '/칟', expected: { filled: '/clear' }, isFilled: false },
  ]

  for (const { surface, text, expected, isFilled } of cases) {
    test(`${surface}: ${text}${isFilled ? '' : ' (채우기 거절)'}`, async ($, on) => {
      const got: Got = {}
      const clock = mock.clock(on)
      on('command.list', () => ({ value: COMMANDS }))
      on('session.surfaces', () => ({ value: [surface] }))
      on('command.run', (_, e) => {
        got.ran = `${e.command}|${e.args}`
        return { text: '' }
      })
      on('prompt.fill', (_, e) => {
        got.filled = e.text
        return { isFilled }
      })
      on('prompt.submit', (_, e) => {
        got.sent = e.text
        return { text: e.text }
      })
      await $.prompt.submit({ text, ...submit })
      await clock.advance(10)
      expect(got).toEqual(expected)
    })
  }
})

describe('데스크톱 앱: 입력창 위 추천', () => {
  const BAND = {
    plugin: 'hanguel-fix',
    surface: 'desktop',
    component: 'AbovePrompt',
    requestId: 'above-prompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 20,
      bodyColumns: 80,
      scroll: { offset: 0, bodyRows: 19 },
      view: {},
    },
  } as const
  const typing = (text: string) =>
    ({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: text }) as const

  test('조합 중인 글자도 읽고, 지우면 사라지고, 읽기를 멈춘다', async ($, on) => {
    let box = ''
    let reads = 0
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => {
      reads++
      return { value: { text: box, cursor: box.length } }
    })
    const ui = await $.ui.mount(BAND)
    const edit = ($.prompt as unknown as Typed).edit

    box = '안녕'
    await edit(typing(box))
    await clock.advance(1000)
    expect(reads).toBe(0) // 일반 글은 읽지 않는다

    // 앱이 알려주는 건 `/`까지. 그 뒤 조합 중인 글자는 직접 읽어야 보인다.
    box = '/'
    await edit(typing(box))
    box = '/ㅕㄴ'
    await clock.advance(130)
    expect(await ui.find({ key: 'usage' })).toBeDefined()

    box = ''
    await clock.advance(130)
    expect(await ui.find({ key: 'usage' })).toBeUndefined()
    const before = reads
    await clock.advance(2000)
    expect(reads).toBe(before)
  })

  test('플러그인이 새로 로드돼 앱이 아직 추천 칸을 그리지 않았어도 뜬다', async ($, on) => {
    let box = '/'
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    await ($.prompt as unknown as Typed).edit(typing(box))

    box = '/ㅕㄴㅁ'
    await clock.advance(130)
    const ui = await $.ui.mount(BAND)
    expect(await ui.find({ key: 'usage' })).toBeDefined()
  })

  test('누르거나 번호를 붙이면 그 명령어가 채워진다', async ($, on) => {
    let filled = ''
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.fill', (_, e) => {
      filled = e.text
      return { isFilled: true }
    })
    const ui = await $.ui.mount(BAND)
    const edit = ($.prompt as unknown as Typed).edit

    await edit(typing('/ㅕㄴ'))
    await clock.settle()
    await ui.press({ key: 'usage' })
    expect(filled).toBe('/usage')
    expect(await ui.find({ key: 'usage' })).toBeUndefined()

    expect((await edit(typing('/ㅕㄴ2'))).text).toBe('/usage-credits ')
    expect((await edit(typing('/ㅕㄴ '))).text).toBe('/usage ')
    expect((await edit(typing('/파일 '))).text).toBe('/파일 ')
    expect((await edit(typing('오늘 /ㅕㄴ '))).text).toBe('오늘 /ㅕㄴ ')
    expect((await edit(typing('/usage '))).text).toBe('/usage ')
    expect((await edit(typing('/ㅕㄴ9'))).text).toBe('/ㅕㄴ9')
    await clock.settle()
  })

  test('앱이 스페이스를 알리지 않아도 읽어서 바꾼다', async ($, on) => {
    let box = '/'
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    on('prompt.fill', (_, e) => {
      box = e.text
      return { isFilled: true }
    })
    await $.ui.mount(BAND)
    await ($.prompt as unknown as Typed).edit(typing(box))

    box = '/ㅕㄴ '
    await clock.advance(130)
    expect(box).toBe('/usage ')
  })

  test('이름을 다 치고 멈출 때만 저절로 바뀌고, 이어 쳐도 이어진다', async ($, on) => {
    let box = '/'
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    on('prompt.fill', (_, e) => {
      box = e.text
      return { isFilled: true }
    })
    await $.ui.mount(BAND)
    const edit = ($.prompt as unknown as Typed).edit
    const type = async (text: string, ms: number) => {
      box = '/'
      await edit(typing(box))
      box = text
      await clock.advance(ms)
      return box
    }

    expect(await type('/ㅕㄴㅁㅎㄷ', 500)).toBe('/ㅕㄴㅁㅎㄷ') // 아직 치는 중
    expect(await type('/ㅕㄴㅁㅎㄷ', 1000)).toBe('/usage')

    box += 'ㄷ' // 조합하던 글자가 한 번 더 남았다
    await clock.advance(1000)
    expect(box).toBe('/usage')
    box += '-ㅊㄱㄷ얏ㄴ' // 바뀐 뒤 더 긴 이름을 이어 쳤다
    await clock.advance(1000)
    expect(box).toBe('/usage-credits')

    expect(await type('/칟ㅁㄱ', 1000)).toBe('/clear')
    for (const text of ['/ㅕㄴ', '/ㅕㄴㅁㅎ', '/챙ㄷ', '/칟', '/ㅕ', '/파일', '/챙ㄷ-ㄱ댶ㄷㅈ', '/ㅕㄴ 알려줘', '/usage']) {
      expect(await type(text, 1000)).toBe(text)
    }
  })

  test('덜 치고 멈추면 추천을 띄운 채 고르기를 기다린다', async ($, on) => {
    let box = '/'
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    on('prompt.fill', (_, e) => {
      box = e.text
      return { isFilled: true }
    })
    const ui = await $.ui.mount(BAND)
    await ($.prompt as unknown as Typed).edit(typing(box))

    box = '/ㅕㄴ'
    await clock.advance(5000)
    expect(box).toBe('/ㅕㄴ')
    expect(await ui.find({ key: 'usage' })).toBeDefined()
    expect(await ui.find({ key: 'usage-credits' })).toBeDefined()
    expect(JSON.stringify(await ui.find({ key: 'row-usage' }))).toContain('Enter')

    box = '/ㅕㄴ2' // 멈춘 뒤에도 번호로 고른다
    await clock.advance(130)
    expect(box).toBe('/usage-credits ')
  })

  test('앱이 바꾼 글을 무시하고 change로 알려도 스페이스가 먹는다', async ($, on) => {
    let box = '/칟 '
    let fills = 0
    let isFilled = true
    const clock = mock.clock(on)
    on('command.list', () => ({ value: COMMANDS }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.change', (_, e) => ({ text: e.text }))
    on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
    on('prompt.fill', (_, e) => {
      fills++
      if (isFilled) box = e.text
      return { isFilled }
    })
    await $.ui.mount(BAND)
    const { edit, change } = $.prompt as unknown as Typed
    const changed = () => change({ text: box, cursor: box.length, origin: { kind: 'engine' } })

    await edit(typing(box)) // 돌려준 글을 앱이 쓰지 않았다
    await clock.advance(130)
    expect(box).toBe('/clear ')

    box = '/칟 '
    await changed()
    await clock.advance(130)
    expect(box).toBe('/clear ')

    // 채우기를 거절당하면 되풀이하지 않는다
    isFilled = false
    fills = 0
    box = '/ㅕㄴ '
    await changed()
    await clock.advance(2000)
    expect(fills).toBe(1)
  })
})
