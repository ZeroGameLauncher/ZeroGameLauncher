import { generateKeyPairSync, sign } from 'crypto'
import { keepTrying, readBuild, readChanges } from '../updater'

jest.mock('../logger')
jest.mock('../config')
jest.mock('../ipc')

const newKeys = () =>
  generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  })

describe('updater', () => {
  it('tries again when the connection fails', async () => {
    const action = jest
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce('done')
    await expect(keepTrying(action, 2, 0)).resolves.toBe('done')

    action.mockReset().mockRejectedValue(new Error('timeout'))
    await expect(keepTrying(action, 3, 0)).rejects.toThrow('timeout')
    expect(action).toHaveBeenCalledTimes(3)
  })

  const { publicKey, privateKey } = newKeys()
  const build = { version: '0.5.0', built: 1, sha256: 'abc' }
  const info = JSON.stringify(build)
  const signature = sign(null, Buffer.from(info), privateKey).toString('base64')

  it('accepts what was signed with the private key', () => {
    expect(readBuild({ info, signature }, publicKey)).toEqual(build)
  })

  it.each([
    {
      reason: 'changed',
      signed: { info: info.replace('abc', 'abd'), signature },
      key: publicKey
    },
    { reason: 'not signed', signed: { info, signature: '' }, key: publicKey },
    {
      reason: 'signed by someone else',
      signed: { info, signature },
      key: newKeys().publicKey
    }
  ])('rejects a build that is $reason', ({ signed, key }) => {
    expect(() => readBuild(signed, key)).toThrow('signature')
  })

  it('reads the changes from the page of a release', () => {
    const downloads = '<p>Unpack it anywhere and run it</p><h3>Windows</h3>'
    const changes = '<h4>New</h4>\n<ul><li>One</li></ul>'
    const page = `<h3>Changes</h3>\n${changes}\n`
    expect(readChanges(page + downloads)).toBe(changes)
    expect(readChanges(downloads + page)).toBe(changes)
    expect(readChanges(downloads)).toBeUndefined()
    expect(readChanges('')).toBeUndefined()
  })
})
