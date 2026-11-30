import { roadsideEmergency, roadsideSteps } from './roadsideSafety.ts';
export function RoadsideSafetyPanel() {
  return <section className="card stack" aria-label="Безопасность при поломке">
    <p className="note">При угрозе жизни или ДТП с пострадавшими в России: <a href={roadsideEmergency.href}>{roadsideEmergency.number} — экстренные службы</a>. Не ждите ответа TrakSOS.</p>
    <details>
      <summary>Поломка на трассе — что делать</summary>
      <p>Краткая справка для России. Откройте номер только когда это безопасно; звонок зависит от возможностей устройства и сети.</p>
      <ol>{roadsideSteps.map(step => <li key={step.title}><strong>{step.title}</strong><p>{step.text}</p></li>)}</ol>
      <p>Справка не отправляет заявку, не определяет диагноз и не подтверждает прибытие помощи. Вне России используйте местный номер экстренных служб.</p>
    </details>
  </section>;
}
