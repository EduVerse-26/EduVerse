'use client';

import { Paperclip } from 'lucide-react';
import { formatFileSize } from '@eduverse/utils';
import type { PostedAnnouncement } from '@/lib/announcement-rules';

/** Message and attachments. `content` is sanitized on the server before it reaches the browser. */
export function AnnouncementBody({ announcement }: { announcement: PostedAnnouncement }) {
  return (
    <div className="space-y-3">
      <div className="rich-content" dangerouslySetInnerHTML={{ __html: announcement.content }} />
      {announcement.attachments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {announcement.attachments.map(file => (
            <a
              key={file.key}
              href={`/api/announcements/file?key=${encodeURIComponent(file.key)}&name=${encodeURIComponent(file.name)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 max-w-full rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs hover:border-primary/40 hover:text-primary transition-colors"
            >
              <Paperclip className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{file.name}</span>
              <span className="text-[10px] text-muted-foreground shrink-0">{formatFileSize(file.size)}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
