'use client';

import { useQuery } from '@tanstack/react-query';
import { listResources } from '@eduverse/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FolderOpen, Download, User, Calendar, ExternalLink, Users, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatFileSize, formatDate, getFileIcon } from '@eduverse/utils';
import { useMemo, useState } from 'react';
import { YEAR_LABELS } from '@/lib/resource-audience';

export default function StudentResourcesPage() {
  const [selectedCourse, setSelectedCourse] = useState<string>('all');
  // The server returns only resources shared with this student's own year & section
  const { data, isLoading } = useQuery({ queryKey: ['studentResources'], queryFn: () => listResources(), refetchOnMount: 'always' });
  const resources = data?.data;
  const viewer = data?.viewer;

  // Course tabs come from the resources this student can actually see
  const courses = useMemo(() => {
    const map = new Map<string, string>();
    resources?.forEach((r) => { if (r.courseId) map.set(r.courseId, r.courseCode || r.courseName || r.courseId); });
    return [...map.entries()].map(([id, code]) => ({ id, code }));
  }, [resources]);

  const filtered = selectedCourse === 'all' ? resources : resources?.filter((r) => r.courseId === selectedCourse);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Learning Resources & Library</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Course handouts, lecture presentations, datasets, and reference notes</p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {viewer?.academicYear && (
            <Badge variant="outline" className="text-xs gap-1 bg-primary/5 text-primary border-primary/30">
              <Users className="w-3 h-3" />
              {YEAR_LABELS[viewer.academicYear]}{viewer.section ? ` · Section ${viewer.section}` : ''}
            </Badge>
          )}
          <Badge variant="outline" className="text-xs">
            {filtered?.length || 0} Files
          </Badge>
        </div>
      </div>

      {data?.error && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="w-4 h-4 shrink-0" /> {data.error}
        </div>
      )}
      {data && !data.error && viewer && (!viewer.academicYear || !viewer.section) && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          Your year or section is missing from your profile, so section-specific materials can&apos;t be shown. Please contact your HOD.
        </div>
      )}

      {courses.length > 1 && (
        <Tabs value={selectedCourse} onValueChange={setSelectedCourse}>
          <TabsList className="flex-wrap h-auto p-1 bg-muted/60">
            <TabsTrigger value="all">All Courses</TabsTrigger>
            {courses.map((c) => (
              <TabsTrigger key={c.id} value={c.id}>{c.code}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => <Card key={i} className="animate-pulse h-48 border border-border/60 bg-muted/20" />)}
        </div>
      ) : !filtered?.length ? (
        <Card className="border border-border/70 shadow-xs">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3">
              <FolderOpen className="w-6 h-6 text-muted-foreground" />
            </div>
            <h3 className="text-base font-semibold text-foreground">No resources yet</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              Files your faculty share with {viewer?.academicYear ? `${YEAR_LABELS[viewer.academicYear]}${viewer.section ? ` Section ${viewer.section}` : ''}` : 'your class'} will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered?.map((resource) => (
            <Card key={resource.id} className="border border-border/70 hover:border-border transition-all shadow-xs group">
              <CardContent className="p-5 flex flex-col justify-between h-full space-y-4">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-muted/80 flex items-center justify-center text-xl shrink-0 border border-border/60">
                      {getFileIcon(resource.fileName || '')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3
                        onClick={() => {
                          if (resource.fileKey) {
                            window.open(`/api/resources/file?key=${encodeURIComponent(resource.fileKey)}`, '_blank', 'noopener,noreferrer');
                          } else if (resource.fileUrl) {
                            window.open(resource.fileUrl, '_blank', 'noopener,noreferrer');
                          }
                        }}
                        className="font-semibold text-sm text-foreground truncate hover:text-primary transition-colors cursor-pointer flex items-center gap-1.5"
                        title="Click to open file"
                      >
                        <span className="truncate">{resource.title}</span>
                        <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-70 transition-opacity shrink-0" />
                      </h3>
                      <p className="text-xs text-muted-foreground truncate">{resource.courseName}</p>
                    </div>
                  </div>

                  {resource.description && (
                    <p className="text-xs text-muted-foreground/80 line-clamp-2 leading-relaxed">
                      {resource.description}
                    </p>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-[10px]">{resource.type}</Badge>
                    {resource.storageProvider === 'cloudflare-r2' && (
                      <Badge variant="outline" className="text-[9px] bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30">
                        R2
                      </Badge>
                    )}
                    {resource.fileSize && (
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {formatFileSize(resource.fileSize)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-border/50 space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1"><User className="w-3 h-3" />{resource.uploadedByName}</span>
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{formatDate(resource.createdAt)}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => {
                        if (resource.fileKey) {
                          window.open(`/api/resources/file?key=${encodeURIComponent(resource.fileKey)}`, '_blank', 'noopener,noreferrer');
                        } else if (resource.fileUrl) {
                          window.open(resource.fileUrl, '_blank', 'noopener,noreferrer');
                        }
                      }}
                      variant="default"
                      size="sm"
                      className="flex-1 text-xs h-8 gap-1.5 shadow-xs"
                      title="Open and view file in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </Button>

                    <Button
                      onClick={() => {
                        if (resource.fileKey) {
                          const downloadUrl = `/api/resources/download?key=${encodeURIComponent(resource.fileKey)}&filename=${encodeURIComponent(resource.fileName || 'material')}`;
                          const link = document.createElement('a');
                          link.href = downloadUrl;
                          link.download = resource.fileName || 'material';
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                        } else if (resource.fileUrl) {
                          window.open(resource.fileUrl, '_blank');
                        }
                      }}
                      variant="outline"
                      size="sm"
                      className="flex-1 text-xs h-8 gap-1.5 hover:bg-muted"
                      title="Download file to computer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
