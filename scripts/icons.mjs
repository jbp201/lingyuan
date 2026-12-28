import { mkdir, readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const svg = await readFile('public/lingyuan.svg')
await mkdir('resources', { recursive: true })
await sharp(svg).resize(512).png().toFile('resources/lingyuan.png')
const frames = await Promise.all(
  [16, 24, 32, 48, 64, 128, 256].map((size) => sharp(svg).resize(size).png().toBuffer()),
)
await writeFile('resources/lingyuan.ico', await pngToIco(frames))
