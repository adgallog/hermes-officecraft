import { useState } from 'react'

import { HOME_PROFILE_LABEL } from '../core/health.js'
import { Icon } from './icons.jsx'

/** `ctx.runAction` never throws and may answer now or later: -> true when the app opened the Profiles view. */
async function openProfiles(ctx) {
  try {
    if (typeof ctx?.runAction !== 'function') return false
    const out = await ctx.runAction('nav.profiles')
    return out?.ok !== false
  } catch {
    return false
  }
}

/**
 * Shown when /health says the active profile has no Officecraft backend (reason `wrong_profile`): the one visible
 * explanation, with the way back. The page recovers by itself once the user switches (health is asked again every 5 s).
 */
export function ProfileNotice({ ctx, t }) {
  const [opened, setOpened] = useState(null)   // null: not tried; true: Profiles opened; false: the app refused
  const name = HOME_PROFILE_LABEL
  const go = async () => setOpened(await openProfiles(ctx))
  return (
    <div className="ux-pn" role="status" data-profile-notice>
      <Icon name="info" size={16} />
      <div className="ux-pn-txt">
        <b>{t('profile.title', name)}</b>
        <span>{t('profile.body', name)}</span>
        {opened === true ? <span data-profile-hint>{t('profile.hint', name)}</span> : null}
        {opened === false ? <span data-profile-fallback>{t('profile.fallback', name)}</span> : null}
      </div>
      <button type="button" className="oc-rp-exit" data-profile-back onClick={go}>{t('profile.back', name)}</button>
    </div>
  )
}
