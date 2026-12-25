import AMDLogo from 'frontend/assets/amd-logo.svg?react'
import NVIDIALogo from 'frontend/assets/nvidia-logo.svg?react'
import IntelLogo from 'frontend/assets/intel-logo.svg?react'
import {
  SpecCard,
  ProgressBar,
  Skeleton,
  PlatformGlyph
} from 'frontend/components/UI'
import type { SystemInformation } from 'backend/utils/systeminfo'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { built, commit } from 'common/build'
import { COPYRIGHT, REPO_URL } from 'common/utils'
import { Link } from 'frontend/components/UI/basics'
import ZeroIcon from 'frontend/components/UI/ZeroIcon'
import { useAwaited } from 'frontend/hooks'
import SteamDeckLogo from 'frontend/assets/steam-deck-logo.svg?react'

function VendorLogo({ model = '' }: { model?: string }) {
  model = model.toLowerCase()

  if (model.includes('nvidia'))
    return <NVIDIALogo className="logo fillWithThemeColor" />
  if (model.includes('amd') || model.includes('advanced micro devices'))
    return <AMDLogo className="logo fillWithThemeColor" />
  if (model.includes('intel'))
    return <IntelLogo className="logo fillWithThemeColor" />
  if (model.includes('apple'))
    return <PlatformGlyph platform="mac" className="logo" />
  return <></>
}

function CPUCard({ cpu }: { cpu: SystemInformation['CPU'] }) {
  const { model, cores } = cpu
  const { t } = useTranslation()

  return (
    <SpecCard
      title={t('settings.systemInformation.cpu')}
      media={<VendorLogo model={model} />}
    >
      <span className="SpecCard__value">{model}</span>
      <span className="SpecCard__meta">
        {t('settings.systemInformation.cpuCores', { numOfCores: cores })}
      </span>
    </SpecCard>
  )
}

interface GPUCardProps {
  gpu: SystemInformation['GPUs'][number]
  gpuNumber: number
  showNumber: boolean
}

function GPUCard({ gpu, gpuNumber, showNumber }: GPUCardProps) {
  const {
    vendorString,
    deviceString,
    deviceId,
    vendorId,
    subdeviceId,
    subvendorId,
    driverVersion
  } = gpu
  const { t } = useTranslation()

  const headingText = showNumber
    ? t('settings.systemInformation.gpuWithNumber', { number: gpuNumber + 1 })
    : t('settings.systemInformation.gpu')

  return (
    <SpecCard title={headingText} media={<VendorLogo model={vendorString} />}>
      <span className="SpecCard__value">{deviceString}</span>
      <span className="SpecCard__meta">
        {t('settings.systemInformation.gpuDriver', { driverVersion })}
      </span>
      <span className="SpecCard__meta">
        DID={deviceId} VID={vendorId}, DSID={subdeviceId} VSID={subvendorId}
      </span>
    </SpecCard>
  )
}

function MemoryProgress({ memory }: { memory: SystemInformation['memory'] }) {
  const { total, used, totalFormatted, usedFormatted } = memory
  const { t } = useTranslation()

  const memoryUsedInPercent = (used / total) * 100

  return (
    <SpecCard title={t('settings.systemInformation.memory')}>
      <span className="SpecCard__value">
        {t('settings.systemInformation.memoryUsage', {
          usedGib: usedFormatted,
          totalGib: totalFormatted
        })}
      </span>
      <ProgressBar value={memoryUsedInPercent} tone="success" />
      <span className="SpecCard__meta">
        {t('settings.systemInformation.memoryPercent', {
          percentUsed: Math.round(memoryUsedInPercent)
        })}
      </span>
    </SpecCard>
  )
}

interface OSInfoProps {
  os: SystemInformation['OS']
  isFlatpak: boolean
}

function OSInfo({ os, isFlatpak }: OSInfoProps) {
  const { t } = useTranslation()

  return (
    <SpecCard
      title={t('settings.systemInformation.os')}
      media={<PlatformGlyph platform={os.platform} className="logo" />}
    >
      <span className="SpecCard__value">
        {isFlatpak
          ? t('settings.systemInformation.osNameFlatpak', { osName: os.name })
          : os.name}
      </span>
      <span className="SpecCard__meta">
        {t('settings.systemInformation.osVersion', {
          versionNumber: os.version
        })}
      </span>
    </SpecCard>
  )
}

function Rows({ rows }: { rows: [name: ReactNode, value: ReactNode][] }) {
  return (
    <ul className="SpecCard__list">
      {rows.map(([name, value], index) => (
        <li key={index} className="SpecCard__listRow">
          <span className="SpecCard__listKey">{name}</span>
          <span className="SpecCard__listValue">{value}</span>
        </li>
      ))}
    </ul>
  )
}

interface SoftwareProps {
  software: SystemInformation['softwareInUse']
}

function AboutZero({ software }: SoftwareProps) {
  const { t } = useTranslation()

  const rows: [string, ReactNode][] = [
    [t('info.app.version'), software.appVersion]
  ]
  if (commit) {
    const date = new Date(built * 1000)
    rows.push(
      [
        t('settings.about.commit'),
        <Link key="commit" href={`${REPO_URL}/commit/${commit}`} external>
          {commit}
        </Link>
      ],
      [t('settings.about.built'), date.toLocaleString()]
    )
  }
  rows.push(
    ['Copyright', COPYRIGHT],
    [t('settings.about.license'), 'GPL-3.0'],
    [
      t('settings.about.source'),
      <Link key="source" href={REPO_URL} external>
        GitHub
      </Link>
    ]
  )

  return (
    <SpecCard
      title="Zero Game Launcher"
      media={<ZeroIcon className="zero-icon" />}
    >
      <Rows rows={rows} />
    </SpecCard>
  )
}

function Tools({ software }: SoftwareProps) {
  const { t } = useTranslation()

  const tools: [name: string, version: string, usedFor: string, url: string][] =
    [
      [
        'Legendary',
        software.legendaryVersion,
        'Epic Games',
        'https://github.com/legendary-gl/legendary'
      ],
      [
        'gogdl',
        software.gogdlVersion,
        'GOG',
        'https://github.com/Heroic-Games-Launcher/heroic-gogdl'
      ],
      [
        'comet',
        software.cometVersion,
        'GOG Galaxy',
        'https://github.com/imLinguin/comet'
      ],
      [
        'Nile',
        software.nileVersion,
        'Amazon Games',
        'https://github.com/imLinguin/nile'
      ],
      [
        'Aurelia',
        software.aureliaVersion,
        'Steam',
        'https://github.com/Drackrath/Aurelia'
      ],
      [
        'butler',
        software.butlerVersion,
        'itch.io',
        'https://github.com/itchio/butler'
      ],
      [
        'Electron',
        software.electronVersion,
        `Chromium ${software.chromiumVersion}, Node.js ${software.nodeVersion}`,
        'https://www.electronjs.org'
      ]
    ]

  return (
    <SpecCard title={t('settings.about.tools')}>
      <Rows
        rows={tools.map(([name, version, usedFor, url]) => [
          <Link key={name} href={url} external>
            {name}
          </Link>,
          `${version} (${usedFor})`
        ])}
      />
    </SpecCard>
  )
}

function SpecCardSkeleton() {
  return (
    <div className="SpecCard SpecCard--loading Panel Panel--translucent Panel--padding-md">
      <Skeleton width="30%" height="12px" />
      <Skeleton width="48px" height="48px" radius="var(--radius-sm)" />
      <Skeleton width="60%" height="18px" />
      <Skeleton width="38%" height="14px" />
    </div>
  )
}

export default function SystemInfo() {
  const { t } = useTranslation()
  const info = useAwaited(window.api.systemInfo.get, false)

  return (
    <div className="systeminfo">
      <div className="systeminfo__grid">
        {!info ? (
          [0, 1, 2, 3].map((i) => <SpecCardSkeleton key={i} />)
        ) : (
          <>
            <AboutZero software={info.softwareInUse} />
            <Tools software={info.softwareInUse} />
            {info.steamDeckInfo.isDeck && (
              <SpecCard
                title={t('settings.systemInformation.systemModel')}
                media={<SteamDeckLogo className="logo fillWithThemeColor" />}
              >
                <span className="SpecCard__value">
                  {t('settings.systemInformation.steamDeck', {
                    model: info.steamDeckInfo.model
                  })}
                </span>
              </SpecCard>
            )}
            <CPUCard cpu={info.CPU} />
            <MemoryProgress memory={info.memory} />
            {info.GPUs.map((gpu, index) => (
              <GPUCard
                key={index}
                gpu={gpu}
                gpuNumber={index}
                showNumber={info.GPUs.length !== 1}
              />
            ))}
            <OSInfo os={info.OS} isFlatpak={info.isFlatpak} />
          </>
        )}
      </div>
    </div>
  )
}
