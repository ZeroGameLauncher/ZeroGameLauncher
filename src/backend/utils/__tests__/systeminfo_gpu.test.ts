import { overrideProcessPlatform } from 'backend/__tests__/platform'
import { genericSpawnWrapper } from '../processes'
import { getGpuInfo } from '../systeminfo/gpu'

jest.mock('../processes', () => ({ genericSpawnWrapper: jest.fn() }))

describe('graphics cards on macOS', () => {
  let original: string
  beforeAll(() => (original = overrideProcessPlatform('darwin')))
  afterAll(() => overrideProcessPlatform(original))

  it.each([
    [
      '{"SPDisplaysDataType":[{"sppci_model":"Apple M1"},{"sppci_model":"AMD Radeon Pro 560"}]}',
      ['Apple M1', 'AMD Radeon Pro 560']
    ],
    ['', []]
  ])('are read from %j', async (stdout, names) => {
    jest.mocked(genericSpawnWrapper).mockResolvedValue({
      stdout,
      stderr: '',
      exitCode: 0,
      signalName: null
    })
    const gpus = await getGpuInfo()
    expect(gpus.map(({ deviceString }) => deviceString)).toEqual(names)
  })
})
