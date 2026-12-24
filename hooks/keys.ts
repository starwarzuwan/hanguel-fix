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
