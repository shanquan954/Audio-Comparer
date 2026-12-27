import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const level = process.argv[2]
if (!['patch', 'minor', 'major'].includes(level)) {
  throw new Error('Usage: node scripts/release-version.mjs <patch|minor|major>')
}

const packagePath = new URL('../package.json', import.meta.url)
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'))
const [major, minor, patch] = pkg.version.split('.').map(Number)
const next = level === 'major'
  ? [major + 1, 0, 0]
  : level === 'minor'
    ? [major, minor + 1, 0]
    : [major, minor, patch + 1]
pkg.version = next.join('.')
fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`)
execFileSync('git', ['add', 'package.json'], { stdio: 'inherit' })
execFileSync('git', ['commit', '-m', `chore: release v${pkg.version}`], { stdio: 'inherit' })
execFileSync('git', ['tag', `v${pkg.version}`], { stdio: 'inherit' })
console.log(`Created v${pkg.version}; push with: git push && git push origin v${pkg.version}`)
