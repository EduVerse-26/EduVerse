'use client';

import { useParams } from 'next/navigation';
import { MeetingRoom } from '@/components/meetings/meeting-room';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <MeetingRoom meetingId={id} />;
}
