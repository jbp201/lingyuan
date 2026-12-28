import { copyFile, mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const out = join('build', 'ocr')
await mkdir(out, { recursive: true })
for (const f of ['worker.min.js', 'worker.min.js.LICENSE.txt']) {
  await copyFile(join('node_modules', 'tesseract.js', 'dist', f), join(out, f))
}
const core = join('node_modules', 'tesseract.js-core')
for (const file of await readdir(core)) {
  if (file.endsWith('-lstm.wasm.js')) await copyFile(join(core, file), join(out, file))
}
await copyFile(join(core, 'LICENSE'), join(out, 'Apache-2.0.txt'))
for (const lang of ['chi_sim', 'eng']) {
  const name = lang + '.traineddata.gz'
  await copyFile(join('node_modules', '@tesseract.js-data', lang, '4.0.0_best_int', name), join(out, name))
}
await writeFile(
  join(out, 'README.txt'),
  'Lingyuan OCR\nTesseract.js, Tesseract.js Core and Tesseract OCR models (chi_sim, eng).\nhttps://github.com/naptha/tesseract.js\nhttps://github.com/tesseract-ocr/tessdata_fast\nLicenses and notices are included in Apache-2.0.txt and dist/licenses/components.txt.\n',
)
