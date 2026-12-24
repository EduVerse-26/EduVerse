'use client';

import React, { useState, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  UploadCloud,
  FileText,
  FileArchive,
  FileImage,
  Video,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Database,
  Cloud,
} from 'lucide-react';
import { toast } from 'sonner';
import { uploadResourceFile } from '@eduverse/api';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { useQuery } from '@tanstack/react-query';
import { getDepartmentSectionsAction } from '@/lib/resource-audience-actions';
import type { ResourceType } from '@eduverse/types';

interface CourseOption {
  id: string;
  name: string;
  code: string;
  semester?: number;
}

const YEAR_LABELS: Record<number, string> = { 1: '1st Year', 2: '2nd Year', 3: '3rd Year', 4: '4th Year' };

interface UploadResourceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courses?: CourseOption[];
  onSuccess?: () => void;
}

const DEFAULT_COURSES: CourseOption[] = [
  { id: 'course-1', name: 'Database Management Systems', code: 'CS301' },
  { id: 'course-2', name: 'Operating Systems', code: 'CS302' },
  { id: 'course-3', name: 'Computer Networks', code: 'CS303' },
  { id: 'course-4', name: 'Design and Analysis of Algorithms', code: 'CS304' },
  { id: 'course-5', name: 'Artificial Intelligence & Machine Learning', code: 'CS305' },
];

export function UploadResourceDialog({
  open,
  onOpenChange,
  courses = DEFAULT_COURSES,
  onSuccess,
}: UploadResourceDialogProps) {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || 'course-1');
  const [resourceType, setResourceType] = useState<ResourceType>('document');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [academicYear, setAcademicYear] = useState<number>(1);
  const [sections, setSections] = useState<string[]>([]); // empty = all sections
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const { data: sectionsByYear } = useQuery({
    queryKey: ['departmentSections', user?.departmentId],
    queryFn: () => getDepartmentSectionsAction(auth, user?.departmentId),
    enabled: open && ready,
  });
  const yearSections = sectionsByYear?.[academicYear] || ['A', 'B', 'C'];

  // Courses of the selected year (semesters 2y-1 and 2y) when semester info is available
  const allCourses = courses.length > 0 ? courses : DEFAULT_COURSES;
  const yearCourses = allCourses.filter(c => !c.semester || Math.ceil(c.semester / 2) === academicYear);
  const availableCourses = yearCourses.length > 0 ? yearCourses : allCourses;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      // Auto-detect resource type if possible
      autoDetectType(file);
    }
  };

  const autoDetectType = (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'pdf') {
      setResourceType('pdf');
    } else if (['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(ext || '')) {
      setResourceType('video');
    } else if (['zip', 'rar', 'tar', 'gz', '7z'].includes(ext || '')) {
      setResourceType('archive');
    } else if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext || '')) {
      setResourceType('image');
    } else {
      setResourceType('document');
    }
    if (!title) {
      // Pre-fill title without extension
      const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
      setTitle(baseName.charAt(0).toUpperCase() + baseName.slice(1));
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      setSelectedFile(file);
      autoDetectType(file);
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setSelectedCourseId(availableCourses[0]?.id || 'course-1');
    setResourceType('document');
    setSelectedFile(null);
    setAcademicYear(1);
    setSections([]);
    setIsUploading(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      toast.error('Please enter a title for the resource.');
      return;
    }

    if (!selectedFile) {
      toast.error('Please select a file to upload to Cloudflare R2.');
      return;
    }

    const course = availableCourses.find((c) => c.id === selectedCourseId) || availableCourses[0];
    const audience = `${YEAR_LABELS[academicYear]} · ${sections.length ? `Section ${sections.join(', ')}` : 'All sections'}`;

    setIsUploading(true);
    const toastId = toast.loading('Uploading file to Cloudflare R2 and saving to Supabase...');

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('courseId', course?.id || '');
      formData.append('courseName', course?.name || '');
      formData.append('courseCode', course?.code || '');
      formData.append('type', resourceType);
      formData.append('uploadedBy', user?.id || 'faculty-1');
      formData.append('uploadedByName', user?.name || 'Faculty Member');
      formData.append('academicYear', String(academicYear));
      formData.append('sections', sections.join(','));
      formData.append('departmentId', user?.departmentId || '');

      const result = await uploadResourceFile(formData);

      if (result.success) {
        const sizeLabel = `${selectedFile.name} (${(selectedFile.size / 1024 / 1024).toFixed(2)} MB)`;
        if (result.data?.storageProvider === 'cloudflare-r2') {
          toast.success(`Resource shared with ${audience}`, { id: toastId, description: sizeLabel });
        } else {
          toast.warning('Resource saved temporarily — Cloudflare R2 is not configured', {
            id: toastId,
            description: `${sizeLabel}. The file is kept in server memory and will be lost when the server restarts.`,
            duration: 8000,
          });
        }
        resetForm();
        onOpenChange(false);
        onSuccess?.();
      } else {
        toast.error('Upload failed', { id: toastId, description: result.error || 'Failed to upload resource.', duration: 12000 });
      }
    } catch (err: any) {
      toast.error(err.message || 'Error occurred while uploading.', { id: toastId });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] p-6 max-h-[90vh] overflow-y-auto">
        <DialogHeader className="space-y-1.5 pb-2 border-b border-border/60">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <UploadCloud className="w-5 h-5 text-primary" />
              Upload Course Material
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-[10px] gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30">
                <Cloud className="w-2.5 h-2.5" />
                Cloudflare R2
              </Badge>
              <Badge variant="outline" className="text-[10px] gap-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                <Database className="w-2.5 h-2.5" />
                Supabase DB
              </Badge>
            </div>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Share handouts, lecture slides, assignments, lab guides, or videos with enrolled students.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Title */}
          <div className="space-y-1.5">
            <Label htmlFor="resource-title" className="text-xs font-semibold">
              Material Title <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="resource-title"
              placeholder="e.g. Chapter 03 - Concurrency & Multithreading Slides"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isUploading}
              className="h-9 text-xs"
              required
            />
          </div>

          {/* Audience: year + sections */}
          <div className="rounded-xl border border-primary/25 bg-primary/[0.03] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Share with <span className="text-rose-500">*</span>
              </Label>
              <span className="text-[10px] text-muted-foreground">Only these students will see this resource</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((y) => (
                <button
                  key={y}
                  type="button"
                  disabled={isUploading}
                  onClick={() => { setAcademicYear(y); setSections([]); }}
                  className={`h-8 rounded-lg border text-[11px] font-medium transition-colors ${
                    academicYear === y ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {YEAR_LABELS[y]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setSections([])}
                className={`px-2.5 h-7 rounded-lg border text-[11px] font-medium transition-colors ${
                  sections.length === 0 ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
                }`}
              >
                All sections
              </button>
              {yearSections.map((s) => {
                const on = sections.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSections((p) => (on ? p.filter((x) => x !== s) : [...p, s].sort()))}
                    className={`px-2.5 h-7 rounded-lg border text-[11px] font-medium transition-colors ${
                      on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Section {s}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Course & Type row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="resource-course" className="text-xs font-semibold">
                Associated Course <span className="text-rose-500">*</span>
              </Label>
              <select
                id="resource-course"
                value={availableCourses.some((c) => c.id === selectedCourseId) ? selectedCourseId : availableCourses[0]?.id}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                disabled={isUploading}
                className="w-full h-9 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50"
              >
                {availableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="resource-type" className="text-xs font-semibold">
                Material Type
              </Label>
              <select
                id="resource-type"
                value={resourceType}
                onChange={(e) => setResourceType(e.target.value as ResourceType)}
                disabled={isUploading}
                className="w-full h-9 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50"
              >
                <option value="pdf">PDF Document / Notes</option>
                <option value="document">Handout / Word / Slides</option>
                <option value="video">Recorded Video Lecture</option>
                <option value="archive">Code Archive / Zip</option>
                <option value="image">Diagram / Infographic</option>
                <option value="other">Other Reference Material</option>
              </select>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="resource-description" className="text-xs font-semibold">
              Description & Notes <span className="text-muted-foreground text-[10px]">(Optional)</span>
            </Label>
            <textarea
              id="resource-description"
              rows={2}
              placeholder="e.g. Recommended reading for Week 4 before Wednesday's laboratory session..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isUploading}
              className="w-full rounded-xl border border-border/80 bg-background p-2.5 text-xs text-foreground shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50 resize-none"
            />
          </div>

          {/* File Upload Dropzone */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">
              Attach File <span className="text-rose-500">*</span>
            </Label>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={handleFileChange}
              disabled={isUploading}
            />

            {!selectedFile ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-primary bg-primary/5'
                    : 'border-border/80 hover:border-primary/60 hover:bg-muted/40'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary mb-2">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <p className="text-xs font-medium text-foreground">
                  <span className="text-primary underline">Click to browse</span> or drag and drop your file here
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Supported formats: PDF, DOCX, PPTX, MP4, ZIP, PNG, JPG (up to 100MB)
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-border/80 bg-card p-3 flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    {resourceType === 'pdf' && <FileText className="w-5 h-5 text-rose-500" />}
                    {resourceType === 'video' && <Video className="w-5 h-5 text-amber-500" />}
                    {resourceType === 'archive' && <FileArchive className="w-5 h-5 text-blue-500" />}
                    {resourceType === 'image' && <FileImage className="w-5 h-5 text-emerald-500" />}
                    {resourceType === 'document' && <FileText className="w-5 h-5 text-primary" />}
                    {resourceType === 'other' && <FileText className="w-5 h-5 text-slate-500" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate">{selectedFile.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {(selectedFile.size / 1024 / 1024).toFixed(2)} MB • Ready for Cloudflare R2
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-rose-500"
                  onClick={handleRemoveFile}
                  disabled={isUploading}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-border/60 flex items-center justify-between sm:justify-between w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetForm();
                onOpenChange(false);
              }}
              disabled={isUploading}
              className="text-xs h-9"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isUploading || !title.trim() || !selectedFile}
              className="text-xs h-9 gap-1.5"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Uploading to R2...
                </>
              ) : (
                <>
                  <UploadCloud className="w-3.5 h-3.5" />
                  Upload Material
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
