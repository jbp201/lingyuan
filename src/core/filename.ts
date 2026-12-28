/** A file created just after midnight should sort into today's local folder. */
export function localStamp(now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_')
}
