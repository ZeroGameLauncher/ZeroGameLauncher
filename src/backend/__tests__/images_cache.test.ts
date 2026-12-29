import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { PassThrough } from 'stream'
import axios from 'axios'

jest.mock('../constants/paths', () => ({
  get appFolder() {
    return process.env.TEST_APP_FOLDER
  }
}))

describe('images cache', () => {
  const folder = mkdtempSync(join(tmpdir(), 'zero-images-'))
  const images = join(folder, 'images-cache')

  beforeAll(() => {
    process.env.TEST_APP_FOLDER = folder
    mkdirSync(images)
  })
  afterAll(() => {
    delete process.env.TEST_APP_FOLDER
    rmSync(folder, { recursive: true, force: true })
  })

  it('keeps shown images and removes those not seen for 60 days', async () => {
    const { getImageFromCache, removeUnseenImages } =
      await import('../images_cache')
    const url = 'https://example.com/a.png'
    const name = createHash('sha256').update(url).digest('hex')
    const period = Math.floor(Date.now() / (30 * 86_400_000))
    for (const ago of [1, 2]) {
      mkdirSync(join(images, `${period - ago}`))
      writeFileSync(join(images, `${period - ago}`, name), `${ago}`)
    }

    await removeUnseenImages()
    expect(readdirSync(images)).toEqual([`${period - 1}`])

    await getImageFromCache(`imagecache://${encodeURIComponent(url)}`)
    expect(readdirSync(join(images, `${period}`))).toEqual([name])
    expect(readdirSync(join(images, `${period - 1}`))).toEqual([])
  })

  it.each([
    [404, 1],
    [503, 2],
    [undefined, 2]
  ])(
    'asks again unless the image does not exist (%s)',
    async (status, requests) => {
      const { getImageFromCache } = await import('../images_cache')
      const request = jest.spyOn(axios, 'request').mockRejectedValue(
        Object.assign(new axios.AxiosError('failed'), {
          response: status && { status }
        })
      )
      const url = `imagecache://${encodeURIComponent(`https://example.com/${status}.png`)}`
      for (let i = 0; i < 2; i++) {
        expect((await getImageFromCache(url)).status).toBe(404)
      }
      expect(request).toHaveBeenCalledTimes(requests)
      request.mockRestore()
    }
  )

  it('gives up on an image that stops in the middle', async () => {
    const { getImageFromCache } = await import('../images_cache')
    const data = new PassThrough()
    data.write('half')
    jest.spyOn(axios, 'request').mockResolvedValue({ data })
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort())
    const url = `imagecache://${encodeURIComponent('https://example.com/slow')}`
    expect((await getImageFromCache(url)).status).toBe(404)
    expect(timeout).toHaveBeenCalled()
    expect(data.destroyed).toBe(true)
  })
})
