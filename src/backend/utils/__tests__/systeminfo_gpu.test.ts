import { overrideProcessPlatform } from 'backend/__tests__/platform'
import { genericSpawnWrapper } from '../processes'
import { getGpuInfo } from '../systeminfo/gpu'

jest.mock('../processes', () => ({ genericSpawnWrapper: jest.fn() }))

const windowsCard = (
  Name: string,
  AdapterCompatibility: string,
  DriverVersion: string,
  PnPDeviceID: string
) => ({ Name, AdapterCompatibility, DriverVersion, PnPDeviceID })

describe('graphics cards', () => {
  const original = process.platform
  afterAll(() => overrideProcessPlatform(original))

  it.each([
    [
      'win32',
      JSON.stringify([
        windowsCard(
          'Qualcomm(R) Adreno(TM) X1-85 GPU',
          'Qualcomm Incorporated',
          '31.0.112.0',
          'ACPI\\VEN_QCOM&DEV_0C36&SUBSYS_CRD08380&REV_0C36\\2&DABA3FF&0'
        ),
        windowsCard(
          'NVIDIA GeForce RTX 4080',
          'NVIDIA',
          '32.0.15.6094',
          'PCI\\VEN_10DE&DEV_2704&SUBSYS_40BC1458&REV_A1\\4&1'
        ),
        windowsCard('Virtual Display', 'Someone', '1.0', 'ROOT\\DISPLAY\\0000')
      ]),
      ['Qualcomm(R) Adreno(TM) X1-85 GPU', 'NVIDIA GeForce RTX 4080']
    ],
    [
      'darwin',
      '{"SPDisplaysDataType":[{"sppci_model":"Apple M1"},{"sppci_model":"AMD Radeon Pro 560"}]}',
      ['Apple M1', 'AMD Radeon Pro 560']
    ],
    ['win32', '', []],
    ['darwin', '', []]
  ])('are read on %s from %j', async (platform, stdout, names) => {
    overrideProcessPlatform(platform)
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
