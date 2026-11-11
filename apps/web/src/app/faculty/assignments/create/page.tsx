'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Creation now happens in a dialog on the Assignments page. */
export default function CreateAssignmentRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/faculty/assignments?new=1'); }, [router]);
  return null;
}
