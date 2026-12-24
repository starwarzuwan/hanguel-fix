import { describe, expect, mock, test } from 'claude-code/testing'

import { shapesOf, toHangul, toKeys } from '../hooks/keys'
import { matchTwins, twinsOf } from '../hooks/twins'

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

describe('한글 조합', () => {
  test('영문 키를 한글 입력기처럼 조합한다', () => {
    expect(toHangul('clear', true)).toBe('칟ㅁㄱ')
    expect(toHangul('code-review', true)).toBe('챙ㄷ-ㄱㄷ퍋ㅈ')
    expect(toHangul('start', true)).toBe('ㄴㅅㅁㄳ')
    expect(toHangul('start', false)).toBe('ㄴㅅㅁㄱㅅ')
    expect(shapesOf('clear', 8).sort()).toEqual(['ㅊ', '치', '칟ㅁㄱ'].sort())
  })

  test('엔진이 한글을 -로 바꿔도 폴더 이름이 겹치지 않는다', () => {
    const folders = twinsOf(COMMANDS).map(({ folder }) => folder)
    expect(folders.every(folder => /^[a-z0-9-]+$/.test(folder))).toBe(true)
    expect(new Set(folders).size).toBe(folders.length)
  })

  test('길이가 같으면 앱처럼 이름순으로 늘어놓는다', () => {
    const commands = ['ultrareview', 'usage-bars', 'usage'].map(name => ({ name, description: '', source: 'user' as const }))
    expect(matchTwins('ㅕ', twinsOf(commands)).map(({ name }) => name)).toEqual(['usage', 'usage-bars', 'ultrareview'])
  })

  test('이름을 치는 동안 언제나 그 명령어가 하나만 잡힌다', () => {
    for (const { name } of COMMANDS) {
      const tail = name.slice(name.indexOf(':') + 1)
      for (let size = 1; size <= Math.min(8, tail.length); size++) {
        for (const isMerging of [true, false]) {
          const found = matchTwins(toHangul(tail.slice(0, size), isMerging), twinsOf(COMMANDS))
          expect(found.filter(twin => twin.name === name).length).toBe(1)
        }
      }
    }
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

  test('얼마나 멈춰 있어도 저절로 바꾸지 않는다', async ($, on) => {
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

    for (const text of ['/ㅕ', '/ㅕㄴㅁㅎㄷ', '/칟ㅁㄱ', '/파일', '/usage']) {
      box = text
      await clock.advance(5000)
      expect(box).toBe(text)
    }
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

describe('데스크톱 앱: 앱의 / 목록', () => {
  const own = (label: string) => ({
    name: `hanguel-fix:${label}`,
    description: '',
    source: 'plugin' as const,
    plugin: 'hanguel-fix',
  })
  const folderOfUsage = twinsOf(COMMANDS).find(({ label }) => label === 'ㅕㄴㅁㅎㄷ·usage')?.folder ?? ''
  const LOADED = [...COMMANDS, ...twinsOf(COMMANDS).map(({ label }) => own(label))]
  const typing = (text: string) =>
    ({ origin: { kind: 'composer' }, text: '', cursor: 0, start: 0, end: 0, inputText: text }) as const

  /** 앱이 받는 목록까지 흉내 낸다: 숨기지 않은 한글 항목의 이름들. */
  const open = async ($: Parameters<Parameters<typeof test>[1]>[0], on: Parameters<Parameters<typeof test>[1]>[1]) => {
    const app = { box: '/', runs: [] as string[] }
    const clock = mock.clock(on)
    on('command.list', () => ({ value: LOADED }))
    on('session.surfaces', () => ({ value: ['desktop'] }))
    on('command.describe', (_, e) => ({ description: e.description, isHidden: e.isHidden }))
    on('command.run', (_, e) => {
      app.runs.push(e.command)
      return { text: '' }
    })
    on('prompt.edit', (_, e) => ({ text: e.inputText, cursor: e.inputText.length }))
    on('prompt.read', () => ({ value: { text: app.box, cursor: app.box.length } }))
    on('prompt.fill', (_, e) => {
      app.box = e.text
      return { isFilled: true }
    })
    const visible = async () => {
      const names: string[] = []
      for (const { name, description } of LOADED) {
        const provider = { plugin: 'engine', tier: 'core' } as const
        const input = { command: name, description, isHidden: false, immediate: false, provider }
        if (!(await $.command.describe(input)).isHidden && name.startsWith('hanguel-fix:')) names.push(name.slice(12))
      }
      return names
    }
    const type = async (text: string) => {
      app.box = '/'
      await ($.prompt as unknown as Typed).edit(typing('/'))
      app.box = text
      await clock.advance(100)
    }

    return { app, clock, visible, type }
  }

  test('한글로 칠 때만, 맞는 것만 띄운다', async ($, on) => {
    const { app, clock, visible, type } = await open($, on)
    expect(await visible()).toEqual([])

    await type('/')
    expect(await visible()).toEqual([])
    await type('/ㅕ')
    expect((await visible()).sort()).toEqual(['ㅕㄴㅁㅎㄷ·usage', 'ㅕㄴㅁㅎㄷ-ㅊㄱㄷ얏ㄴ·usage-credits'].sort())
    await type('/치') // 조합 중인 모양
    expect(await visible()).toEqual(['치·clear'])
    await type('/칟')
    expect(await visible()).toEqual(['칟ㅁㄱ·clear'])
    await type('/us')
    expect(await visible()).toEqual([])

    await type('/ㅕ')
    app.box = ''
    await clock.advance(100)
    expect(await visible()).toEqual([])
  })

  test('목록에서 고르면 진짜 명령어로 바뀐다', async ($, on) => {
    const { app, clock, visible, type } = await open($, on)

    // 앱은 이름에 한글이 있으면 영문 별명(폴더 이름)을 대신 넣는다. 한글 이름이 와도 바꾼다.
    for (const inserted of [folderOfUsage, 'ㅕㄴㅁㅎㄷ·usage']) {
      await type('/ㅕ')
      app.box = `/hanguel-fix:${inserted} `
      await clock.advance(100)
      expect(app.box).toBe('/usage ')
    }
    await clock.advance(1000)
    expect(await visible()).toEqual([])

    for (const [text, expected] of [
      ['/ㅕ2', '/usage-credits '],
      ['/ㅕ1', '/usage '],
      ['/ㅕ ', '/usage '],
      ['/ㅕ9', '/ㅕ9'],
      ['/ㅠㄱ1', '/superpowers:brainstorming '],
    ] as const) {
      await type(text)
      expect(app.box).toBe(expected)
    }
    expect(app.runs).toEqual([])
  })

  test('앱 목록에 뜨면 입력창 위에는 띄우지 않고, 오타일 때만 띄운다', async ($, on) => {
    const { type } = await open($, on)
    const ui = await $.ui.mount({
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
    })

    await type('/챙ㄷ')
    expect(await ui.find({ key: 'code-review' })).toBeUndefined()
    await type('/챙ㄷ-ㄱ댶ㄷㅈ')
    expect(await ui.find({ key: 'code-review' })).toBeDefined()
  })

  test('바뀌기 전에 보내도 모델에 보내지 않는다', async ($, on) => {
    const { app } = await open($, on)
    let sent = ''
    on('prompt.submit', (_, e) => {
      sent = e.text
      return { text: e.text }
    })
    for (const inserted of [folderOfUsage, 'ㅕㄴㅁㅎㄷ·usage']) {
      app.box = ''
      await $.prompt.submit({ text: `/hanguel-fix:${inserted}`, wait: false, origin: { kind: 'composer' } })
      expect([app.box, sent]).toEqual(['/usage', ''])
    }
    await $.prompt.submit({ text: `/hanguel-fix:${folderOfUsage} 이건 뭐야?`, wait: false, origin: { kind: 'composer' } })
    expect([app.box, sent]).toEqual(['/usage 이건 뭐야?', ''])
  })
})

describe('한글 항목 만들기', () => {
  for (const [title, isMade] of [['처음에는 만든다', false], ['다 있으면 그대로 둔다', true]] as const) {
    test(title, async ($, on) => {
      const files: Record<string, string> = {}
      const folders = twinsOf(COMMANDS).map(({ folder }) => folder)
      const clock = mock.clock(on)
      on('command.list', () => ({ value: COMMANDS }))
      on('fs.exists', () => ({ value: isMade }))
      on('fs.list', () => ({ value: folders.map(name => ({ name, kind: 'dir' as const, size: 0 })) }))
      on('fs.write', (_, e) => {
        files[e.path.replaceAll('\\', '/').split('/skills/')[1] ?? ''] = JSON.stringify(e)
        return { value: undefined }
      })
      on('session.start', (_, e) => ({ cwd: e.cwd }))
      await $.session.start({ cwd: '/', source: 'startup' } as never)
      await clock.advance(10)
      await clock.settle()

      expect(Object.keys(files).sort()).toEqual(isMade ? [] : folders.map(folder => `${folder}/SKILL.md`).sort())
      if (!isMade) expect(Object.values(files).find(text => text.includes('ㅕㄴㅁㅎㄷ·usage'))).toContain('disable-model-invocation: true')
    })
  }
})
