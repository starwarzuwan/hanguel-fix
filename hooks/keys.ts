// 두벌식 자판의 한글을 같은 자리의 영문 키로 되돌린다.
const INITIAL = ['r', 'R', 's', 'e', 'E', 'f', 'a', 'q', 'Q', 't', 'T', 'd', 'w', 'W', 'c', 'z', 'x', 'v', 'g']
const VOWEL = ['k', 'o', 'i', 'O', 'j', 'p', 'u', 'P', 'h', 'hk', 'ho', 'hl', 'y', 'n', 'nj', 'np', 'nl', 'b', 'm', 'ml', 'l']
const FINAL = ['', 'r', 'R', 'rt', 's', 'sw', 'sg', 'e', 'f', 'fr', 'fa', 'fq', 'ft', 'fx', 'fv', 'fg', 'a', 'q', 'qt', 't', 'T', 'd', 'w', 'c', 'z', 'x', 'v', 'g']
// ㄱ(U+3131)부터 ㅎ(U+314E)까지, 유니코드 순서
const CONSONANT = ['r', 'R', 'rt', 's', 'sw', 'sg', 'e', 'E', 'f', 'fr', 'fa', 'fq', 'ft', 'fx', 'fv', 'fg', 'a', 'q', 'Q', 'qt', 't', 'T', 'd', 'w', 'W', 'c', 'z', 'x', 'v', 'g']

export const hasHangul = (text: string): boolean => /[\u3131-\u3163\uac00-\ud7a3]/.test(text)

/** `챙ㄷ` → `code`. 한글이 아닌 글자는 그대로 두고, 명령어에 맞춰 소문자로 돌려준다. */
export const toKeys = (text: string): string =>
  [...text]
    .map(char => {
      const code = char.charCodeAt(0)

      if (code >= 0xac00 && code <= 0xd7a3) {
        const index = code - 0xac00

        return (
          (INITIAL[Math.floor(index / 588)] ?? '') +
          (VOWEL[Math.floor((index % 588) / 28)] ?? '') +
          (FINAL[index % 28] ?? '')
        )
      }

      if (code >= 0x3131 && code <= 0x314e) return CONSONANT[code - 0x3131] ?? char
      if (code >= 0x314f && code <= 0x3163) return VOWEL[code - 0x314f] ?? char

      return char
    })
    .join('')
    .toLowerCase()

const isConsonant = (key: string): boolean => /^[a-z]$/i.test(key) && !VOWEL.includes(key)

/**
 * 영문 키를 한글 자판으로 쳤을 때 입력창에 보이는 글: `clear` → `칟ㅁㄱ`. 모음 없이 이어진 자음을
 * `ㄳ`처럼 합치는 입력기와 `ㄱㅅ`으로 두는 입력기가 있어, `isMerging`으로 고른다.
 */
export const toHangul = (keys: string, isMerging: boolean): string => {
  let text = ''
  let first = ''
  let vowel = ''
  let last = ''

  const flush = () => {
    if (first !== '' && vowel !== '') {
      text += String.fromCharCode(
        0xac00 + (INITIAL.indexOf(first) * 21 + VOWEL.indexOf(vowel)) * 28 + FINAL.indexOf(last),
      )
    } else if (first !== '') text += String.fromCharCode(0x3131 + CONSONANT.indexOf(first))
    else if (vowel !== '') text += String.fromCharCode(0x314f + VOWEL.indexOf(vowel))

    first = vowel = last = ''
  }

  for (const key of keys) {
    if (VOWEL.includes(key)) {
      if (last !== '') {
        // 받침은 다음 글자의 첫소리로 넘어간다: `칠` + `ㅏ` → `치라`
        const moved = last.slice(-1)
        last = last.slice(0, -1)
        flush()
        first = moved
      } else if (first.length > 1) {
        const moved = first.slice(-1)
        first = first.slice(0, -1)
        flush()
        first = moved
      } else if (vowel !== '' && !((first !== '' || isMerging) && VOWEL.includes(vowel + key))) flush()

      vowel += key
    } else if (isConsonant(key)) {
      if (first !== '' && vowel !== '' && FINAL.includes(last + key)) last += key
      else if (isMerging && first !== '' && vowel === '' && CONSONANT.includes(first + key)) first += key
      else {
        flush()
        first = key
      }
    } else {
      flush()
      text += key
    }
  }

  flush()
  return text
}

/**
 * 이름을 한 글자씩 치는 동안 입력창에 보이는 모든 모양. 다른 모양의 앞부분인 것은 뺀다:
 * `clear` → `ㅊ`, `치`, `칟ㅁㄱ`(`칟`과 `칟ㅁ`은 `칟ㅁㄱ`의 앞부분이다).
 */
export const shapesOf = (name: string, max: number): string[] => {
  const shapes = new Set<string>()

  for (const isMerging of [true, false]) {
    shapes.add(toHangul(name, isMerging))
    for (let size = 1; size <= Math.min(max, name.length); size++) shapes.add(toHangul(name.slice(0, size), isMerging))
  }

  const all = [...shapes].filter(hasHangul)
  return all.filter(shape => !all.some(other => other !== shape && other.startsWith(shape)))
}
