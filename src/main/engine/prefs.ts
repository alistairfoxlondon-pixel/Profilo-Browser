import fsp from 'node:fs/promises'
import path from 'node:path'
import type { FingerprintConfig } from '@shared/types'

/**
 * Seed a profile's Preferences before the first launch.
 *
 * This is what removes the two bars Chrome shows on a fresh automated profile:
 *  1. "You are using an unsupported command-line flag" — suppressed by --test-type
 *     (see launcher) plus these prefs.
 *  2. "Chrome didn't shut down correctly / Restore pages?" — cleared by writing
 *     exit_type: Normal + exited_cleanly: true.
 *
 * It also pins privacy defaults so a profile behaves identically on every launch:
 * WebRTC never exposes a non-proxied route, no password/autofill prompts, no
 * translate bubble, no first-run "set as default" nudge.
 */
/**
 * Force a clean-shutdown marker after the browser exits.
 *
 * Chrome rewrites exit_type to "Crashed" while it runs (and again on a forced kill),
 * which makes the *next* launch show the "Restore pages?" bubble. Rewriting it after
 * teardown guarantees the bubble never appears.
 */
export async function markCleanExit(userDataDir: string): Promise<void> {
  try {
    for (const rel of [path.join('Default', 'Preferences'), 'Local State']) {
      const file = path.join(userDataDir, rel)
      let data: Record<string, any>
      try {
        data = JSON.parse(await fsp.readFile(file, 'utf8'))
      } catch {
        continue
      }
      data.profile = { ...(data.profile ?? {}), exit_type: 'Normal', exited_cleanly: true }
      await fsp.writeFile(file, JSON.stringify(data), 'utf8')
    }
  } catch {
    /* best effort */
  }
}

export async function seedPreferences(
  userDataDir: string,
  fp: FingerprintConfig,
  opts: { restoreSession?: boolean } = {}
): Promise<void> {
  const defaultDir = path.join(userDataDir, 'Default')
  await fsp.mkdir(defaultDir, { recursive: true })
  const file = path.join(defaultDir, 'Preferences')

  let existing: Record<string, any> = {}
  try {
    existing = JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch {
    existing = {}
  }

  const webrtcPolicy =
    fp.webRTC === 'disabled'
      ? 'disable_non_proxied_udp'
      : fp.webRTC === 'proxy'
        ? 'disable_non_proxied_udp'
        : 'default'

  const prefs = {
    ...existing,
    profile: {
      ...(existing.profile ?? {}),
      // clean shutdown markers: removes the "Restore pages?" bubble
      exit_type: 'Normal',
      exited_cleanly: true,
      /*
       * Leave permissions at their stock value (ask). Pre-granting geolocation or
       * notifications shows up as "granted" where a real fresh profile reports
       * "prompt" - a fingerprint mismatch for no benefit.
       */
      default_content_setting_values: {
        ...(existing.profile?.default_content_setting_values ?? {})
      }
    },
    // never prompt to become the default browser
    browser: {
      ...(existing.browser ?? {}),
      has_seen_welcome_page: true,
      check_default_browser: false,
      show_home_button: false
    },
    // no "save password?" / autofill bubbles (key names Chrome actually honours)
    credentials_enable_service: false,
    profile_password_manager_enabled: false,
    credentials_enable_autosignin: false,
    autofill: {
      ...(existing.autofill ?? {}),
      enabled: false,
      profile_enabled: false,
      credit_card_enabled: false,
      iban_enabled: false,
      upload_credit_card_enabled: false
    },
    // no translate popup fighting the profile's locale
    translate: {
      ...(existing.translate ?? {}),
      enabled: false,
      enabled_languages: {}
    },
    // WebRTC: never leak a non-proxied route
    webrtc: {
      ...(existing.webrtc ?? {}),
      ip_handling_policy: webrtcPolicy,
      multiple_routes_enabled: false,
      nonproxied_udp_enabled: fp.webRTC === 'real',
      udp_port_range: undefined
    },
    // quiet UI
    intl: { ...(existing.intl ?? {}), accept_languages: fp.languages.join(','), charset_default: 'UTF-8' },
    savefile: { ...(existing.savefile ?? {}), default_directory: path.join(userDataDir, 'Downloads') },
    download: { ...(existing.download ?? {}), default_directory: path.join(userDataDir, 'Downloads'), prompt_for_download: false },
    signin: { ...(existing.signin ?? {}), allowed: false, allowed_on_next_startup: false },
    sync: { ...(existing.sync ?? {}), requested: false },
    // 1 = reopen the last session, 5 = start clean. Crash bubbles stay off either way.
    session: {
      ...(existing.session ?? {}),
      restore_on_startup: opts.restoreSession === false ? 5 : 1,
      startup_urls: []
    },
    // suppress the automation infobar state that Chrome persists
    enable_do_not_track: fp.doNotTrack,
    distribution: {
      ...(existing.distribution ?? {}),
      skip_first_run_ui: true,
      skip_first_run_ml: true,
      show_welcome_page: false,
      import_search_engine: false,
      import_history: false,
      make_chrome_default: false,
      make_chrome_default_for_user: false,
      suppress_first_run_default_browser_prompt: true
    }
  }

  await fsp.writeFile(file, JSON.stringify(prefs), 'utf8')

  // "Local State" carries the exit state used by the restore-bubble decision
  const localStateFile = path.join(userDataDir, 'Local State')
  let localState: Record<string, any> = {}
  try {
    localState = JSON.parse(await fsp.readFile(localStateFile, 'utf8'))
  } catch {
    localState = {}
  }
  localState.profile = { ...(localState.profile ?? {}), exit_type: 'Normal', exited_cleanly: true }
  localState.browser = { ...(localState.browser ?? {}), check_default_browser: false }
  localState.distribution = {
    ...(localState.distribution ?? {}),
    skip_first_run_ui: true,
    make_chrome_default: false,
    suppress_first_run_default_browser_prompt: true
  }
  await fsp.writeFile(localStateFile, JSON.stringify(localState), 'utf8')
}
