import type { AccessContext, Session } from '../api/generated/types.gen';
import { PractitionerShell } from '../patients/PractitionerShell';
import { resolveZone } from '../record/zone';
import type { briefRoute } from './routes';
import { BriefPage } from './BriefPage';
import { TaskArea } from './TaskArea';
import '../record/record.css';
import '../scheduling/scheduling.css';
import './brief.css';

export default function BriefArea({ session, context, contexts, route, select, signOut, expire }: {
  session: Session;
  context: AccessContext;
  contexts: AccessContext[];
  route: NonNullable<ReturnType<typeof briefRoute>>;
  select: (path: string) => void;
  signOut: () => void;
  expire: () => void;
}) {
  const { practiceId } = context;
  const zone = resolveZone(context.timezone);
  return <PractitionerShell session={session} context={context} contexts={contexts} select={select} signOut={signOut}
    area={route.view === 'brief' ? 'brief' : 'tasks'}>
    {route.view === 'brief' ? <BriefPage practiceId={practiceId} base={route.base} recordId={route.recordId}
      versionId={route.versionId} zone={zone} expire={expire} />
      : <TaskArea practiceId={practiceId} base={route.base} taskId={route.taskId} zone={zone} expire={expire} />}
  </PractitionerShell>;
}
