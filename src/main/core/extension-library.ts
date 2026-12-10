import type { Extension } from '@shared/types'

export type LibraryEntry = Omit<
  Extension,
  'id' | 'installed' | 'version' | 'installedAt' | 'filePath' | 'scope'
> & {
  /** When set, the item is opened in the store instead of downloaded directly. */
  searchUrl?: string
}

/**
 * Curated extension library.
 *
 * `slug` is the Chrome Web Store id or Firefox add-on slug used for installation.
 * Items without a resolvable id expose `searchUrl` so the UI can still guide the user.
 */
export const EXTENSION_LIBRARY: LibraryEntry[] = [
  {
    name: 'Dark Reader',
    description: 'Dynamic dark theme for every site with per-site tuning.',
    browser: 'chrome',
    slug: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
    storeUrl: 'https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh',
    category: 'Appearance',
    installs: '6M+',
    rating: 4.6,
    recommended: true
  },
  {
    name: 'Dark Mode',
    description: 'One-click night mode for any website.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/dark%20mode',
    searchUrl: 'https://chromewebstore.google.com/search/dark%20mode',
    category: 'Appearance',
    installs: '1M+',
    rating: 4.3,
    recommended: true
  },
  {
    name: 'Dark Mode & Light Mode Switcher',
    description: 'Toggle any page between dark and light with a hotkey.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/dark%20mode%20switcher',
    searchUrl: 'https://chromewebstore.google.com/search/dark%20mode%20switcher',
    category: 'Appearance',
    installs: '500K+',
    rating: 4.2
  },
  {
    name: 'Enable Right Click',
    description: 'Restores right click, copy and selection on protected pages.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/enable%20right%20click',
    searchUrl: 'https://chromewebstore.google.com/search/enable%20right%20click',
    category: 'Productivity',
    installs: '400K+',
    rating: 4.1,
    recommended: true
  },
  {
    name: 'Absolute Right Click',
    description: 'Unblocks context menus and text selection everywhere.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/absolute%20right%20click',
    searchUrl: 'https://chromewebstore.google.com/search/absolute%20right%20click',
    category: 'Productivity',
    installs: '200K+',
    rating: 4.0
  },
  {
    name: 'HTTP Tracker',
    description: 'Inspect request headers, redirects and tracker calls live.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/http%20tracker',
    searchUrl: 'https://chromewebstore.google.com/search/http%20tracker',
    category: 'Developer',
    installs: '150K+',
    rating: 4.0
  },
  {
    name: 'uBlock Origin',
    description: 'Efficient wide-spectrum content blocker.',
    browser: 'chrome',
    slug: 'cjpalhdlnbpafiamejdnhcphjbkeiagm',
    storeUrl: 'https://chromewebstore.google.com/detail/ublock-origin/cjpalhdlnbpafiamejdnhcphjbkeiagm',
    category: 'Privacy',
    installs: '40M+',
    rating: 4.7,
    recommended: true
  },
  {
    name: 'AdGuard AdBlocker',
    description: 'Blocks ads, popups and trackers with cosmetic filtering.',
    browser: 'chrome',
    slug: 'bgnkhhnnamicmpeenaelnjfhikgbkllg',
    storeUrl: 'https://chromewebstore.google.com/detail/adguard/bgnkhhnnamicmpeenaelnjfhikgbkllg',
    category: 'Privacy',
    installs: '15M+',
    rating: 4.6
  },
  {
    name: 'Bitwarden',
    description: 'Open-source password manager with autofill.',
    browser: 'chrome',
    slug: 'nngceckbapebfimnlniiiahkandclblb',
    storeUrl: 'https://chromewebstore.google.com/detail/bitwarden/nngceckbapebfimnlniiiahkandclblb',
    category: 'Security',
    installs: '10M+',
    rating: 4.6,
    recommended: true
  },
  {
    name: 'Tampermonkey',
    description: 'Userscript manager for automating and customising pages.',
    browser: 'chrome',
    slug: 'dhdgffkkebhmkfjojejmpbldmpobfkfo',
    storeUrl: 'https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo',
    category: 'Developer',
    installs: '10M+',
    rating: 4.5
  },
  {
    name: 'Proxy SwitchyOmega',
    description: 'Per-profile proxy switching rules.',
    browser: 'chrome',
    slug: 'padekgcemlokbadohgkifijomclgjgif',
    storeUrl: 'https://chromewebstore.google.com/detail/switchyomega/padekgcemlokbadohgkifijomclgjgif',
    category: 'Network',
    installs: '3M+',
    rating: 4.4
  },
  {
    name: 'Wappalyzer',
    description: 'Detect the technology stack behind any site.',
    browser: 'chrome',
    slug: 'gppongmhjkpfnbhagpmjfkannfbllamg',
    storeUrl: 'https://chromewebstore.google.com/detail/wappalyzer/gppongmhjkpfnbhagpmjfkannfbllamg',
    category: 'Developer',
    installs: '2M+',
    rating: 4.3
  },
  {
    name: 'JSON Viewer',
    description: 'Pretty-print JSON API responses in the browser.',
    browser: 'chrome',
    slug: 'bcjindcccaagfpapjjmafapmmgkkhgoa',
    storeUrl: 'https://chromewebstore.google.com/detail/json-formatter/bcjindcccaagfpapjjmafapmmgkkhgoa',
    category: 'Developer',
    installs: '2M+',
    rating: 4.4
  },
  {
    name: 'Session Buddy',
    description: 'Save and restore tab sessions per profile.',
    browser: 'chrome',
    slug: 'edacconmaakjimmfgnblocblbcdcpbko',
    storeUrl: 'https://chromewebstore.google.com/detail/session-buddy/edacconmaakjimmfgnblocblbcdcpbko',
    category: 'Productivity',
    installs: '1M+',
    rating: 4.5
  },
  {
    name: 'Awesome Screenshot',
    description: 'Capture, annotate and share screenshots.',
    browser: 'chrome',
    slug: 'alelhddbbhepgpmgidjdcjakblofbmce',
    storeUrl: 'https://chromewebstore.google.com/detail/awesome-screenshot/alelhddbbhepgpmgidjdcjakblofbmce',
    category: 'Productivity',
    installs: '2M+',
    rating: 4.2
  },
  {
    name: 'Grammarly',
    description: 'Writing assistant for spelling and tone.',
    browser: 'chrome',
    slug: 'kbfnbcaeplbcioakkpcpgfkobkghlhen',
    storeUrl: 'https://chromewebstore.google.com/detail/grammarly/kbfnbcaeplbcioakkpcpgfkobkghlhen',
    category: 'Productivity',
    installs: '10M+',
    rating: 4.5
  },
  {
    name: 'Google Translate',
    description: 'Inline translation for selected text.',
    browser: 'chrome',
    slug: 'aapbdbdomjkkjkaonfhkkikfgjllcleb',
    storeUrl: 'https://chromewebstore.google.com/detail/google-translate/aapbdbdomjkkjkaonfhkkikfgjllcleb',
    category: 'Productivity',
    installs: '20M+',
    rating: 4.4
  },
  {
    name: 'Ghostery Tracker & Ad Blocker',
    description: 'Blocks trackers and shows who is watching.',
    browser: 'chrome',
    slug: 'mlomiejdfkolichcflejclcbmpeaniij',
    storeUrl: 'https://chromewebstore.google.com/detail/ghostery/mlomiejdfkolichcflejclcbmpeaniij',
    category: 'Privacy',
    installs: '5M+',
    rating: 4.4,
    recommended: true
  },
  {
    name: 'Cookie Editor',
    description: 'Inspect, edit and export cookies per site.',
    browser: 'chrome',
    slug: 'fdpohaocaechififmbbbbbknoalclacl',
    storeUrl: 'https://chromewebstore.google.com/detail/cookie-editor/fdpohaocaechififmbbbbbknoalclacl',
    category: 'Developer',
    installs: '1M+',
    rating: 4.2
  },
  {
    name: 'WebRTC Leak Shield',
    description: 'Blocks WebRTC from revealing local and public IPs.',
    browser: 'chrome',
    slug: '',
    storeUrl: 'https://chromewebstore.google.com/search/webrtc%20leak',
    searchUrl: 'https://chromewebstore.google.com/search/webrtc%20leak',
    category: 'Privacy',
    installs: '500K+',
    rating: 4.0
  },
  {
    name: 'Video DownloadHelper',
    description: 'Detect and save media streams from pages.',
    browser: 'chrome',
    slug: 'lmjnegcaeklhafolokijcfjliaokphfk',
    storeUrl: 'https://chromewebstore.google.com/detail/video-downloadhelper/lmjnegcaeklhafolokijcfjliaokphfk',
    category: 'Media',
    installs: '3M+',
    rating: 4.1
  },
  {
    name: 'Dark Reader (Firefox)',
    description: 'Dark theme engine for Firefox profiles.',
    browser: 'firefox',
    slug: 'darkreader',
    storeUrl: 'https://addons.mozilla.org/firefox/addon/darkreader/',
    category: 'Appearance',
    installs: '500K+',
    rating: 4.5
  },
  {
    name: 'uBlock Origin (Firefox)',
    description: 'Content blocker for Firefox profiles.',
    browser: 'firefox',
    slug: 'ublock-origin',
    storeUrl: 'https://addons.mozilla.org/firefox/addon/ublock-origin/',
    category: 'Privacy',
    installs: '8M+',
    rating: 4.7
  },
  {
    name: 'Bitwarden (Firefox)',
    description: 'Password manager for Firefox profiles.',
    browser: 'firefox',
    slug: 'bitwarden-password-manager',
    storeUrl: 'https://addons.mozilla.org/firefox/addon/bitwarden-password-manager/',
    category: 'Security',
    installs: '400K+',
    rating: 4.4
  }
]
