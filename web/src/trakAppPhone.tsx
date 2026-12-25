import { APPROVED_VISUALS } from './approvedVisuals.ts';
import { NavGlyph } from './navGlyph.tsx';

// Illustrated preview of the customer workspace, not a RuStore screenshot
// or a live order. The controls inside the phone are intentionally decorative.
export function TrakAppPhone({className = ''}:{className?:string}) {
  return <div className={['traksos-app-phone',className].filter(Boolean).join(' ')} aria-hidden="true">
    <div className="traksos-app-phone-screen">
      <span className="traksos-app-phone-camera"/>
      <div className="traksos-app-phone-brand">
        <img className="traksos-app-phone-icon" src="/icon-192.png?v=approved-20261120" alt="" width="24" height="24" decoding="async" loading="eager"/>
        <img className="traksos-app-phone-mark" src={APPROVED_VISUALS.logo} width="274" height="46" alt=""/>
      </div>
      <strong className="traksos-app-phone-title">Рабочий стол</strong>
      <div className="traksos-app-phone-order"><i/> <span><b>Мои заявки</b><small>Статус и история</small></span><i className="traksos-app-phone-arrow">›</i></div>
      <div className="traksos-app-phone-section">Вызвать помощь</div>
      <div className="traksos-app-phone-services">
        <span><NavGlyph glyph="wrench"/>Мастер</span><span><NavGlyph glyph="tow"/>Эвакуатор</span>
        <span><NavGlyph glyph="garage"/>СТО</span><span><NavGlyph glyph="headset"/>Связь</span>
      </div>
      <span className="traksos-app-phone-home"/>
    </div>
  </div>;
}
