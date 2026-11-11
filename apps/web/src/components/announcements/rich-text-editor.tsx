'use client';

import { useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Image as ImageExtension } from '@tiptap/extension-image';
import {
  Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Loader2, Quote, Redo2, Strikethrough, Underline, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function ToolButton({ label, active, disabled, onClick, children }: {
  label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={!!active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep the text selection in the editor
      onClick={onClick}
      className={`h-7 w-7 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
    >
      {children}
    </button>
  );
}

/**
 * Rich text box with formatting, links and images (toolbar, paste or drag-and-drop).
 * Mount it fresh for each announcement: `initialHtml` is only read on mount.
 */
export function RichTextEditor({ initialHtml, onChange, uploadImage, onUploadingChange, placeholder }: {
  initialHtml: string;
  onChange: (html: string, text: string) => void;
  /** Uploads an image and returns its URL. */
  uploadImage: (file: File) => Promise<string>;
  onUploadingChange?: (uploading: boolean) => void;
  placeholder?: string;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const [uploading, setUploading] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  const insertImages = async (files: File[]) => {
    const images = files.filter(f => f.type.startsWith('image/'));
    if (!images.length) return false;
    setUploading(n => n + images.length);
    onUploadingChange?.(true);
    let remaining = images.length;
    await Promise.all(images.map(async (file) => {
      try {
        const src = await uploadImage(file);
        editorRef.current?.chain().focus().setImage({ src, alt: file.name }).run();
      } catch (err: any) {
        toast.error(err?.message || `Could not upload ${file.name}`);
      } finally {
        remaining -= 1;
        setUploading(n => n - 1);
        if (remaining === 0) onUploadingChange?.(false);
      }
    }));
    return true;
  };

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    content: initialHtml,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: { openOnClick: false, protocols: ['http', 'https', 'mailto'] },
      }),
      ImageExtension,
    ],
    editorProps: {
      attributes: { class: 'rich-content rich-editor-area', 'aria-label': 'Announcement message' },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files || []);
        if (!files.some(f => f.type.startsWith('image/'))) return false;
        void insertImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files || []);
        if (!files.some(f => f.type.startsWith('image/'))) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getHTML(), e.getText()),
  });
  editorRef.current = editor;

  const applyLink = () => {
    if (!editor) return;
    const url = linkUrl.trim();
    if (!url) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: /^(https?:|mailto:)/i.test(url) ? url : `https://${url}` }).run();
    setLinkOpen(false);
    setLinkUrl('');
  };

  const size = 'w-3.5 h-3.5';
  const chain = () => editor!.chain().focus();

  return (
    <div className="rounded-xl border border-input bg-background overflow-hidden focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary">
      <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-1 border-b border-border/70 bg-muted/30">
        <ToolButton label="Bold" active={editor?.isActive('bold')} disabled={!editor} onClick={() => chain().toggleBold().run()}><Bold className={size} /></ToolButton>
        <ToolButton label="Italic" active={editor?.isActive('italic')} disabled={!editor} onClick={() => chain().toggleItalic().run()}><Italic className={size} /></ToolButton>
        <ToolButton label="Underline" active={editor?.isActive('underline')} disabled={!editor} onClick={() => chain().toggleUnderline().run()}><Underline className={size} /></ToolButton>
        <ToolButton label="Strikethrough" active={editor?.isActive('strike')} disabled={!editor} onClick={() => chain().toggleStrike().run()}><Strikethrough className={size} /></ToolButton>
        <span className="w-px h-4 bg-border mx-1" />
        <ToolButton label="Heading" active={editor?.isActive('heading', { level: 2 })} disabled={!editor} onClick={() => chain().toggleHeading({ level: 2 }).run()}><Heading2 className={size} /></ToolButton>
        <ToolButton label="Subheading" active={editor?.isActive('heading', { level: 3 })} disabled={!editor} onClick={() => chain().toggleHeading({ level: 3 }).run()}><Heading3 className={size} /></ToolButton>
        <ToolButton label="Bullet list" active={editor?.isActive('bulletList')} disabled={!editor} onClick={() => chain().toggleBulletList().run()}><List className={size} /></ToolButton>
        <ToolButton label="Numbered list" active={editor?.isActive('orderedList')} disabled={!editor} onClick={() => chain().toggleOrderedList().run()}><ListOrdered className={size} /></ToolButton>
        <ToolButton label="Quote" active={editor?.isActive('blockquote')} disabled={!editor} onClick={() => chain().toggleBlockquote().run()}><Quote className={size} /></ToolButton>
        <span className="w-px h-4 bg-border mx-1" />
        <ToolButton
          label="Link"
          active={editor?.isActive('link')}
          disabled={!editor}
          onClick={() => { setLinkUrl(editor?.getAttributes('link').href || ''); setLinkOpen(o => !o); }}
        >
          <Link2 className={size} />
        </ToolButton>
        <ToolButton label="Insert image" disabled={!editor} onClick={() => fileInput.current?.click()}>
          {uploading > 0 ? <Loader2 className={`${size} animate-spin`} /> : <ImagePlus className={size} />}
        </ToolButton>
        <span className="w-px h-4 bg-border mx-1" />
        <ToolButton label="Undo" disabled={!editor?.can().undo()} onClick={() => chain().undo().run()}><Undo2 className={size} /></ToolButton>
        <ToolButton label="Redo" disabled={!editor?.can().redo()} onClick={() => chain().redo().run()}><Redo2 className={size} /></ToolButton>
      </div>

      {linkOpen && (
        <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border/70">
          <Input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } }}
            placeholder="https://example.com (leave empty to remove the link)"
            className="h-7 text-xs"
            autoFocus
          />
          <Button type="button" size="sm" className="h-7 text-xs" onClick={applyLink}>Apply</Button>
        </div>
      )}

      <div className="relative">
        {editor?.isEmpty && placeholder && (
          <p className="absolute left-3 top-2.5 text-xs text-muted-foreground pointer-events-none">{placeholder}</p>
        )}
        <EditorContent editor={editor} />
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        className="hidden"
        onChange={(e) => { void insertImages(Array.from(e.target.files || [])); e.target.value = ''; }}
      />
    </div>
  );
}
