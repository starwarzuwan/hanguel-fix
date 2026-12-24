export type Found<T> = {
  commands: T[]
  /** 앞부분이 맞는 게 없어서, 오타로 보고 비슷한 이름을 찾은 결과인지. */
  isGuess: boolean
}

const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)

  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      )
    }
    row = next
  }

  return row[b.length] ?? 0
}

/** `plugin:skill`은 `skill`만 쳐도 찾는다. */
export const tailOf = (name: string): string => name.slice(name.indexOf(':') + 1)

/** 앞부분이 맞는 명령어를 짧은 이름부터. 하나도 없을 때만 한두 글자 틀린 것을 찾는다. */
export const findCommands = <T extends { name: string }>(typed: string, commands: readonly T[], max: number): Found<T> => {
  if (typed === '') return { commands: [], isGuess: false }

  const rank = ({ name }: T): number => {
    const lower = name.toLowerCase()
    if (lower === typed) return 0
    if (lower.startsWith(typed)) return 1
    if (tailOf(lower).startsWith(typed)) return 2
    return 3
  }
  const hits = commands
    .map(command => ({ command, rank: rank(command) }))
    .filter(hit => hit.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.command.name.length - b.command.name.length)

  if (hits.length > 0) return { commands: hits.slice(0, max).map(hit => hit.command), isGuess: false }

  const allowed = Math.min(2, Math.floor(typed.length / 5))
  const near = commands
    .map(command => ({ command, off: distance(typed, tailOf(command.name.toLowerCase())) }))
    .filter(({ off }) => off <= allowed)
    .sort((a, b) => a.off - b.off)

  return { commands: near.slice(0, max).map(({ command }) => command), isGuess: true }
}
