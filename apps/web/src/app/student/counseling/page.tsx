'use client';

import { useState } from 'react';
import { Building2, GraduationCap, UserCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChatPanel } from '@/components/counselling/chat-panel';
import type { ChatPartner } from '@/lib/counselling-rules';

const ROLE_LABELS: Record<string, string> = { hod: 'Head of Department', faculty: 'Faculty Mentor' };

export default function StudentCounselingPage() {
  const [mentor, setMentor] = useState<ChatPartner | null>(null);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Mentorship & Counseling</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Direct communication channel with your designated academic mentor</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <ChatPanel
            onPartner={setMentor}
            emptyTitle="No counsellor assigned yet"
            emptyText="You can chat here once your HOD or a faculty member selects you as their counselling student."
          />
        </div>

        <Card className="border border-border/70 shadow-xs self-start">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground">
              <UserCircle className="w-4 h-4 text-primary" />
              Your Counsellor
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {mentor ? (
              <>
                <p className="text-sm font-semibold text-foreground">{mentor.name}</p>
                <p className="flex items-center gap-2 text-muted-foreground"><GraduationCap className="w-3.5 h-3.5" />{mentor.detail || ROLE_LABELS[mentor.role]}</p>
                {mentor.departmentName && <p className="flex items-center gap-2 text-muted-foreground"><Building2 className="w-3.5 h-3.5" />{mentor.departmentName}</p>}
              </>
            ) : (
              <p className="text-muted-foreground">Not assigned yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
