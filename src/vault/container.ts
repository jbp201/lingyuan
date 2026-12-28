const encoder = new TextEncoder()
const magic = encoder.encode('LYVAULT1')
const saltBytes = 16,
  ivBytes = 12,
  headerBytes = magic.length + saltBytes + ivBytes
export const vaultLimit = 32 * 1024 * 1024

async function passwordKey(pass: string, salt: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt') {
  const raw = encoder.encode(pass)
  try {
    const key = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey'])
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
      key,
      { name: 'AES-GCM', length: 256 },
      false,
      [usage],
    )
  } finally {
    raw.fill(0)
  }
}
export async function sealVault(record: unknown, pass: string) {
  if (pass.trim().length < 8) throw new Error('请使用至少 8 个字符的独立备份口令。')
  const salt = crypto.getRandomValues(new Uint8Array(saltBytes))
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes))
  const header = new Uint8Array(headerBytes)
  header.set(magic)
  header.set(salt, magic.length)
  header.set(iv, magic.length + salt.length)
  const raw = encoder.encode(JSON.stringify(record))
  try {
    if (raw.length + headerBytes + 16 > vaultLimit)
      throw new Error('所选内容超过 32 MB，请按项目分开备份或取消附件。')
    const key = await passwordKey(pass, salt, 'encrypt')
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: header, tagLength: 128 },
      key,
      raw,
    )
    const out = new Uint8Array(header.length + cipher.byteLength)
    out.set(header)
    out.set(new Uint8Array(cipher), header.length)
    return out
  } finally {
    raw.fill(0)
  }
}
export async function openVault(file: File, pass: string): Promise<unknown> {
  if (file.size > vaultLimit || file.size <= headerBytes + 16)
    throw new Error('请选择 32 MB 以内的完整灵元备份。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!magic.every((v, i) => bytes[i] === v))
    throw new Error('文件格式无法识别，请选择灵元导出的 .lyvault 文件。')
  const header = bytes.subarray(0, headerBytes)
  const salt = header.subarray(magic.length, magic.length + saltBytes)
  const iv = header.subarray(magic.length + saltBytes)
  const key = await passwordKey(pass, salt, 'decrypt')
  let plain: Uint8Array<ArrayBuffer> | undefined
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: header, tagLength: 128 },
        key,
        bytes.subarray(headerBytes),
      ),
    )
    return JSON.parse(new TextDecoder().decode(plain)) as unknown
  } catch {
    throw new Error('口令不匹配或文件已损坏。本机资料未改动。')
  } finally {
    plain?.fill(0)
  }
}
