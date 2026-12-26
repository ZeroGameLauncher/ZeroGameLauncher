/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'

import WikiLink from 'frontend/screens/Game/GamePage/components/WikiLink'
import { AnticheatDisabledMessage } from 'frontend/screens/Library/components/InstallModal/DownloadDialog/options'
import { gamepage as enGamepage } from '../../../public/locales/en.json'
import { gamepage as esGamepage } from '../../../public/locales/es.json'

jest.mock('frontend/helpers', () => ({}))

type Language = 'en' | 'es'

const catalogs = { en: enGamepage, es: esGamepage }

const LITERAL_ENTITIES = /&(nbsp|quot|amp|lt|gt);/

async function renderWithI18n(language: Language, ui: React.ReactElement) {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    fallbackLng: 'en',
    ns: ['gamepage'],
    defaultNS: 'gamepage',
    interpolation: { escapeValue: false },
    resources: { [language]: { gamepage: catalogs[language] } },
    react: { useSuspense: false }
  })

  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nextProvider>
  )
}

describe('Trans renders the catalog for the active namespace', () => {
  it('translates the known fixes link', async () => {
    const { container } = await renderWithI18n(
      'es',
      <WikiLink wikiLink="https://example.com/known-fixes" />
    )

    expect(screen.queryByText('Open page')).toBeNull()
    const link = screen.getByText('Abrir página').closest('a')
    expect(link?.getAttribute('href')).toBe('https://example.com/known-fixes')
    expect(container.textContent).not.toMatch(LITERAL_ENTITIES)
  })

  it('translates the anticheat disabled installation warning', async () => {
    const { container } = await renderWithI18n(
      'es',
      <AnticheatDisabledMessage />
    )

    expect(container.textContent).toContain('antitrampas')
    expect(container.textContent).not.toContain(
      'This game uses anticheat software'
    )
  })

  it.each([
    ['es', /léala:\sAbrir página/],
    ['en', /read this:\sOpen page/]
  ] as const)(
    'renders characters instead of HTML entities in %s',
    async (language, link) => {
      const wiki = await renderWithI18n(
        language,
        <WikiLink wikiLink="https://example.com/known-fixes" />
      )
      expect(wiki.container.textContent).toMatch(link)
      expect(wiki.container.textContent).not.toMatch(LITERAL_ENTITIES)
    }
  )
})
