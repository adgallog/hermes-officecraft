import { host } from '@hermes/plugin-sdk'
import { useState } from 'react'

import { HOME_PROFILE_LABEL, goHome } from '../core/health.js'
import { Icon } from './icons.jsx'

/**
 * Shown when /health says the active profile has no Officecraft backend (reason `wrong_profile`): the one visible
 * explanation, with the way back. The page recovers by itself once the user switches (health is asked again every 5 s).
 */
export function ProfileNotice({ ctx, t }) {
  const [way, setWay] = useState(null)   // null: not tried; else what `goHome` answered
  const name = HOME_PROFILE_LABEL
  const go = async () => setWay(await goHome(host, ctx))
  return (
    <div className="ux-pn" role="status" data-profile-notice>
      <Icon name="info" size={16} />
      <div className="ux-pn-txt">
        <b>{t('profile.title', name)}</b>
        <span>{t('profile.body', name)}</span>
        {way === 'opened' ? <span data-profile-hint>{t('profile.hint', name)}</span> : null}
        {way === 'refused' ? <span data-profile-fallback>{t('profile.fallback', name)}</span> : null}
      </div>
      <button type="button" className="oc-rp-exit" data-profile-back onClick={go}>{t('profile.back', name)}</button>
    </div>
  )
}
