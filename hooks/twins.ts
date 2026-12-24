import type { CommandInfo } from 'claude-code'

import { shapesOf } from './keys'
import { tailOf } from './match'

/**
 * 앱의 `/` 목록에 띄우는 한글 항목. 앱은 친 글자가 이름에 그대로 있어야 찾아 주므로,
 * `ㅕㄴㅁㅎㄷ·usage`(`label`)라는 이름의 스킬을 두고 고르면 `usage`(`name`)로 바꾼다.
 */
export type Twin = { label: string; name: string; description: string; folder: string }

/** 치는 도중의 모양까지 항목으로 두는 글자 수. 이보다 길게 칠 때는 이미 몇 개로 좁혀져 있다. */
const MAX_KEYS = 8

/**
 * 스킬 폴더 이름. 엔진이 한글을 `-`로 바꿔 별명으로 쓰므로, 한글로 두면 `ㅊ·clear`와 `치·clear`가
 * 겹쳐 하나가 사라진다. 앱은 이름에 한글이 있으면 고를 때 이 별명을 대신 입력창에 넣는다.
 */
const folderOf = (tail: string, label: string): string => {
  let hash = 0x811c9dc5
  for (let i = 0; i < label.length; i++) hash = Math.imul(hash ^ label.charCodeAt(i), 0x01000193) >>> 0

  return `${tail}-${hash.toString(36)}`
}

export const twinsOf = (commands: readonly CommandInfo[]): Twin[] => {
  const taken = new Set<string>()
  const isPlugin = ({ name }: CommandInfo) => name.includes(':')
  // 이름이 겹치면 원래 명령어가 짧은 이름을 갖는다.
  const ordered = [...commands.filter(command => !isPlugin(command)), ...commands.filter(isPlugin)]

  return ordered.flatMap(({ name, description }) => {
    const tail = tailOf(name)
    if (!/^[a-z0-9][\w-]*$/i.test(tail)) return []

    const key = tail.toLowerCase()
    const shown = taken.has(key) ? `${tail}(${name.slice(0, name.indexOf(':'))})` : tail
    taken.add(key)

    return shapesOf(key, MAX_KEYS).map(shape => {
      const label = `${shape}·${shown}`
      return { label, name, description, folder: folderOf(key, label) }
    })
  })
}

/** 지금까지 친 글로 시작하는 항목을 명령어마다 하나씩, 앱이 늘어놓는 순서(짧은 것부터, 같으면 이름순)대로. */
export const matchTwins = (typed: string, twins: readonly Twin[]): Twin[] => {
  const found = new Map<string, Twin>()
  for (const twin of twins) {
    if (!found.has(twin.name) && twin.label.startsWith(typed)) found.set(twin.name, twin)
  }

  return [...found.values()].sort((a, b) => a.label.length - b.label.length || a.label.localeCompare(b.label))
}

/** 모델에는 보이지 않는 스킬(`disable-model-invocation`)이라 토큰을 쓰지 않는다. */
export const skillFile = ({ label, name }: Twin): string => `---
name: ${JSON.stringify(label)}
description: ${JSON.stringify(`/${name}`)}
disable-model-invocation: true
---

hanguel-fix가 /${name} 로 바꾸지 못하고 그대로 전달한 항목입니다. /${name} 를 직접 입력해 달라고 알려 주세요.
`
