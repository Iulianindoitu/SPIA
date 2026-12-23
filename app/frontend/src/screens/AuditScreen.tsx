import { AuditPanel } from '../components/AuditPanel'

/** The audit log, one click away; the same panel is also in Settings. */
export function AuditScreen() {
  return (
    <section className="mx-auto max-w-(--content-width) p-(--space-6)">
      <AuditPanel heading={false} />
    </section>
  )
}
