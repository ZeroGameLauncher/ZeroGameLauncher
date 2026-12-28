// Writes the files that tell installed versions about this build. They only
// accept them with a signature of the private key in UPDATE_KEY.
// Usage: sign-update.mjs <folder with the files> <commit they were built from>
import { execFileSync } from 'child_process'
import { createHash, createPublicKey, sign } from 'crypto'
import { readdirSync, readFileSync, writeFileSync } from 'fs'

const { UPDATE_KEY } = process.env
const [folder, commit] = process.argv.slice(2)
if (UPDATE_KEY) {
  const key = createPublicKey(UPDATE_KEY).export({
    type: 'spki',
    format: 'pem'
  })
  if (!readFileSync('src/backend/updater.ts', 'utf-8').includes(key)) {
    throw new Error('UPDATE_KEY does not belong to the key in updater.ts')
  }
  const { version } = JSON.parse(readFileSync('package.json', 'utf-8'))
  // The date that install-deps gave to the builds
  const date = execFileSync('git', ['log', '-1', '--format=%ct', commit])
  const built = Number(date)
  for (const file of readdirSync(folder)) {
    const system = /^Zero-(.+)-Portable\.(zip|tar\.gz)$/.exec(file)?.[1]
    if (!system) continue
    // The same name as in updater.ts
    const name = `Zero_update-${system}.json`
    const hash = createHash('sha256').update(readFileSync(`${folder}/${file}`))
    const sha256 = hash.digest('hex')
    const info = JSON.stringify({
      version,
      // As short as in electron.vite.config.ts
      commit: commit.slice(0, 7),
      built,
      sha256
    })
    const signature = sign(null, Buffer.from(info), UPDATE_KEY)
    writeFileSync(
      `${folder}/${name}`,
      JSON.stringify({ info, signature: signature.toString('base64') })
    )
  }
} else {
  console.log('::warning::No UPDATE_KEY, installed versions will not see this')
}
