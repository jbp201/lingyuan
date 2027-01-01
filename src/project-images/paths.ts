import { safeSegment } from '../code/files'

export const imageLimit = 8 * 1024 * 1024
const extension = /\.(?:png|jpe?g|webp)$/iu
const restricted =
  /(?:^[.~]|(?:^|[ ._-])(?:credentials?|passwd|passwords?|secrets?|private|tokens?|private[-_]?keys?|api[-_]?keys?|access[-_]?tokens?|recovery[-_]?codes?|ssh|otp|2fa|keystore|id_(?:rsa|dsa|ecdsa|ed25519))(?:[ ._-]|\d|$)|(?:密码|口令|密钥|私钥|凭据|令牌|验证码|助记词|恢复码|身份证|银行卡|支付码|收款码|机密|隐私|私密)|\.(?:p8|ppk|jceks|kdb|gpg|asc|crt|der|pem|key|p12|pfx|p7b|p7c)(?:\.|$))/iu

function visible(part: string, leaf: boolean) {
  if (part.length > 240 || restricted.test(part) || /[\p{Cf}\p{Cs}]/u.test(part)) return false
  return leaf ? extension.test(part) && safeSegment(part.replace(extension, '.txt')) : safeSegment(part)
}

/** The raster channel is strictly read-only. Keep binary names out of
 * relativeName, text discovery, project editing, search and delivery. */
export function projectImage(path: string) {
  if (typeof path !== 'string' || !path || path.length > 600 || !extension.test(path)) return false
  const parts = path.split('/')
  return (
    parts.length <= 32 &&
    parts.every((part, i) => {
      const leaf = i === parts.length - 1
      return visible(part, leaf) && visible(part.normalize('NFKC'), leaf)
    })
  )
}

export function imageType(path: string) {
  return /\.png$/iu.test(path) ? 'png' : /\.webp$/iu.test(path) ? 'webp' : 'jpeg'
}
export type ImageType = ReturnType<typeof imageType>
export type RasterHeader = { type: ImageType; width: number; height: number }
export type ImageSnapshot = RasterHeader & {
  version: string
  size: number
  modified: number
  bytes?: Uint8Array
}
