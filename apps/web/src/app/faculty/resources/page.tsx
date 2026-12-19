'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { listResources, deleteResource } from '@eduverse/api';
import { getFacultyTeachingOptionsAction } from '@/lib/assessments-actions';
import { useServerAuth } from '@/lib/use-server-auth';
import { audienceLabel, YEAR_LABELS } from '@/lib/resource-audience';
import { Users } from 'lucide-react';
import { Card, CardContent, CardHeader, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  FileText,
  Plus,
  Download,
  FileArchive,
  FileImage,
  Video,
  Trash2,
  Search,
  ExternalLink,
  Cloud,
  Database,
  Calendar,
  User,
  Loader2,
  FileCode,
} from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { UploadResourceDialog } from '@/components/upload-resource-dialog';
import { formatFileSize, formatDate } from '@eduverse/utils';
import { toast } from 'sonner';

export default function ResourcesPage() {
  const queryClient = useQueryClient();
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCourse, setSelectedCourse] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Courses this faculty member teaches in their department (for filtering and uploading)
  const { auth: serverAuth, ready: authReady } = useServerAuth();
  const { data: courses } = useQuery({
    queryKey: ['facultyTeachingCourses'],
    queryFn: async () => (await getFacultyTeachingOptionsAction(serverAuth)).map(o => ({ id: o.courseId, name: o.courseName, code: o.courseCode, semester: o.semester })),
    enabled: authReady,
  });

  // Fetch learning resources from Supabase / API
  // Loaded once; search and filters run in the browser, so typing doesn't wait on the server.
  const {
    data: allResources,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['resources'],
    queryFn: async () => {
      const res = await listResources();
      if (res.error) toast.error(res.error);
      return res.data;
    },
  });

  const resources = useMemo(() => {
    const search = searchQuery.trim().toLowerCase();
    const year = selectedYear === 'all' ? 0 : Number(selectedYear);
    return (allResources || []).filter(r =>
      (selectedCourse === 'all' || r.courseId === selectedCourse) &&
      (selectedType === 'all' || r.type === selectedType) &&
      (!year || r.academicYear === year) &&
      (!search ||
        r.title.toLowerCase().includes(search) ||
        (r.description || '').toLowerCase().includes(search) ||
        (r.fileName || '').toLowerCase().includes(search))
    );
  }, [allResources, searchQuery, selectedCourse, selectedType, selectedYear]);

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async ({ id, fileKey }: { id: string; fileKey?: string }) => {
      return deleteResource(id, fileKey);
    },
    onMutate: ({ id }) => {
      setDeletingId(id);
    },
    onSuccess: (result) => {
      if (result.success) {
        toast.success('Resource and associated storage file deleted.');
        queryClient.invalidateQueries({ queryKey: ['resources'] });
      } else {
        toast.error(result.error || 'Failed to delete resource.');
      }
    },
    onError: (err: any) => {
      toast.error(err.message || 'Error deleting resource.');
    },
    onSettled: () => {
      setDeletingId(null);
    },
  });

  const handleDelete = (id: string, fileKey?: string, title?: string) => {
    if (confirm(`Are you sure you want to delete "${title || 'this resource'}"? This will also remove the file from Cloudflare R2.`)) {
      deleteMutation.mutate({ id, fileKey });
    }
  };

  const handleOpen = (resource: any) => {
    if (resource.fileKey) {
      const openUrl = `/api/resources/file?key=${encodeURIComponent(resource.fileKey)}`;
      window.open(openUrl, '_blank', 'noopener,noreferrer');
    } else if (resource.fileUrl) {
      window.open(resource.fileUrl, '_blank', 'noopener,noreferrer');
    } else {
      toast.info('No file URL available to preview.');
    }
  };

  const handleDownload = (resource: any) => {
    if (resource.fileKey) {
      // Use our secure download streaming route
      const downloadUrl = `/api/resources/download?key=${encodeURIComponent(resource.fileKey)}&filename=${encodeURIComponent(resource.fileName || 'document')}`;
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = resource.fileName || 'document';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Starting download: ${resource.fileName || resource.title}`);
    } else if (resource.fileUrl) {
      window.open(resource.fileUrl, '_blank');
    } else {
      toast.info('No downloadable file attached to this resource.');
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'video':
        return <Video className="w-5 h-5 text-rose-500" />;
      case 'image':
        return <FileImage className="w-5 h-5 text-amber-500" />;
      case 'archive':
        return <FileArchive className="w-5 h-5 text-indigo-500" />;
      case 'pdf':
        return <FileText className="w-5 h-5 text-red-500" />;
      default:
        return <FileText className="w-5 h-5 text-blue-500" />;
    }
  };

  const courseOptions = courses?.map((c) => ({ id: c.id, name: c.name, code: c.code, semester: c.semester })) || [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">Course Materials & Handouts</h2>
            <Badge variant="outline" className="hidden sm:inline-flex text-[10px] gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30">
              <Cloud className="w-3 h-3" />
              Cloudflare R2
            </Badge>
            <Badge variant="outline" className="hidden sm:inline-flex text-[10px] gap-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
              <Database className="w-3 h-3" />
              Supabase
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Upload and distribute syllabus materials, lab manuals, datasets, and presentation slides to Cloudflare R2
          </p>
        </div>

        <Button
          id="btn-upload-material"
          onClick={() => setIsUploadOpen(true)}
          size="sm"
          className="h-9 gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Upload Material
        </Button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-card/60 p-3 rounded-2xl border border-border/70">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by title, description, or filename..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-xs bg-background/80"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="h-9 rounded-xl border border-border/80 bg-background px-3 py-1 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">All Years</option>
            {[1, 2, 3, 4].map((y) => (
              <option key={y} value={y}>{YEAR_LABELS[y]}</option>
            ))}
          </select>

          <select
            value={selectedCourse}
            onChange={(e) => setSelectedCourse(e.target.value)}
            className="h-9 rounded-xl border border-border/80 bg-background px-3 py-1 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">All Courses</option>
            {courseOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>

          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="h-9 rounded-xl border border-border/80 bg-background px-3 py-1 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">All Types</option>
            <option value="pdf">PDF</option>
            <option value="document">Document</option>
            <option value="video">Video</option>
            <option value="archive">Archive</option>
            <option value="image">Image</option>
          </select>
        </div>
      </div>

      {/* Grid of Resources */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i} className="animate-pulse h-48 border border-border/60 bg-muted/20" />
          ))}
        </div>
      ) : resources && resources.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resources.map((resource) => (
            <Card
              key={resource.id}
              className="border border-border/70 hover:border-border transition-all shadow-xs flex flex-col justify-between group hover:shadow-md"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-4 p-5 pb-3">
                <div className="w-10 h-10 bg-muted/70 rounded-xl flex items-center justify-center border border-border/60 shrink-0 group-hover:scale-105 transition-transform">
                  {getIcon(resource.type || 'document')}
                </div>
                <div className="flex items-center gap-1.5">
                  {resource.storageProvider === 'cloudflare-r2' && (
                    <Badge variant="outline" className="text-[9px] bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30">
                      R2
                    </Badge>
                  )}
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {resource.courseCode || 'General'}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="p-5 pt-0 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-1">
                  <h3
                    onClick={() => handleOpen(resource)}
                    className="font-semibold text-sm text-foreground line-clamp-1 hover:text-primary transition-colors cursor-pointer flex items-center gap-1.5"
                    title="Click to open file"
                  >
                    <span>{resource.title}</span>
                    <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-70 transition-opacity shrink-0" />
                  </h3>
                  <CardDescription className="line-clamp-2 text-xs">
                    {resource.description || 'No additional notes provided for this file.'}
                  </CardDescription>
                  {resource.courseName && (
                    <p className="text-[11px] text-muted-foreground/80 truncate pt-0.5">
                      {resource.courseName}
                    </p>
                  )}
                  <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                    <Users className="w-3 h-3" />
                    {audienceLabel(resource)}
                  </span>
                </div>

                <div className="space-y-3 pt-3 border-t border-border/60">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1 truncate max-w-[140px]">
                      <User className="w-3 h-3 shrink-0" />
                      {resource.uploadedByName || 'Faculty'}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-muted shrink-0">
                      {resource.fileSize ? formatFileSize(resource.fileSize) : 'Document'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => handleOpen(resource)}
                      variant="default"
                      size="sm"
                      className="flex-1 h-8 text-xs gap-1.5 shadow-xs"
                      title="Open and view file in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </Button>

                    <Button
                      onClick={() => handleDownload(resource)}
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 text-xs gap-1.5 hover:bg-muted"
                      title="Download file to computer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </Button>

                    <Button
                      onClick={() => handleDelete(resource.id, resource.fileKey, resource.title)}
                      disabled={deletingId === resource.id}
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                      title="Delete Material"
                    >
                      {deletingId === resource.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="col-span-full">
          <EmptyState
            title="No resources found"
            description={
              searchQuery || selectedCourse !== 'all' || selectedType !== 'all'
                ? 'No materials matched your filter criteria. Try clearing your filters.'
                : 'Upload syllabus materials, problem sets, and lecture slides to Cloudflare R2 bucket for your students.'
            }
            actionLabel="Upload Material"
            onAction={() => setIsUploadOpen(true)}
          />
        </div>
      )}

      {/* Upload Material Dialog with Cloudflare R2 & Supabase */}
      <UploadResourceDialog
        open={isUploadOpen}
        onOpenChange={setIsUploadOpen}
        courses={courseOptions}
        onSuccess={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ['resources'] });
        }}
      />
    </div>
  );
}
