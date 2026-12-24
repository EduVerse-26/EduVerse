'use client';

import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { UserCog, Search, Mail, Phone, BookOpen, UserPlus, Upload, Download, FileSpreadsheet } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { getInitials, phoneInputValue, PHONE_DIGITS } from '@eduverse/utils';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getFacultyAction, addFacultyAction, addBulkFacultyAction, deleteFacultyAction, editFacultyAction } from './actions';
import { Trash2, Edit2 } from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';

/** The HOD's own faculty account (created with the HOD) is listed here but can't be deleted from this page. */
const isHodRecord = (f: any) => !!f?.isHod || f?.designation === 'Head of Department';

export default function HodFacultyPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingFaculty, setEditingFaculty] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  
  const departmentId = user?.departmentId || (user?.role === 'admin' ? '' : 'dept-1');

  const { data: faculty, isLoading } = useQuery({
    queryKey: ['faculty', departmentId],
    queryFn: () => getFacultyAction(auth),
  });

  const [newFaculty, setNewFaculty] = useState({
    name: '',
    email: '',
    phone: '',
    designation: 'Assistant Professor',
    specialization: '',
    joiningDate: new Date().toISOString().split('T')[0],
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      const res = await addFacultyAction(auth, { ...newFaculty, departmentId });
      if (!res.success) throw new Error(res.error);
      return res;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['faculty', departmentId] });
      if (data.emailResult?.success && data.emailResult?.mode !== 'development') {
        toast.success('Faculty member added and credentials emailed!');
      } else if (data.emailResult?.mode === 'development') {
        toast.warning('Faculty member added, but email was simulated (SMTP not configured).');
      } else {
        toast.warning(`Faculty member added, but email failed: ${data.emailResult?.error || 'Unknown error'}`);
      }
      if (data.password) toast.info(`Temporary password: ${data.password}`);
      setIsAddOpen(false);
      setNewFaculty({
        name: '', email: '', phone: '', designation: 'Assistant Professor', specialization: '', joiningDate: new Date().toISOString().split('T')[0],
      });
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to add faculty');
    }
  });

  
  const editMutation = useMutation({
    mutationFn: async () => {
      const res = await editFacultyAction(auth, {
        userId: editingFaculty.userId || editingFaculty.id,
        name: editingFaculty.name,
        phone: editingFaculty.phone,
        designation: editingFaculty.designation,
        specialization: editingFaculty.specialization,
      });
      if (!res.success) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['faculty', departmentId] });
      toast.success('Faculty member updated successfully!');
      setIsEditOpen(false);
      setEditingFaculty(null);
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to update faculty');
    }
  });

  const handleBulkUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws);
        
        if (data.length === 0) {
          toast.error('The uploaded Excel file is empty.');
          return;
        }

        toast.loading('Uploading faculty data...');
        // Ensure the array contains strictly plain objects to satisfy Next.js Server Actions
        const plainData = JSON.parse(JSON.stringify(data));
        const res = await addBulkFacultyAction(auth, plainData);
        toast.dismiss();
        
        if (res.success) {
          queryClient.invalidateQueries({ queryKey: ['faculty', departmentId] });
          if (res.emailSentCount === res.successCount) {
            toast.success(`Successfully added ${res.successCount} faculty members and emailed credentials!`);
          } else {
            toast.warning(`Added ${res.successCount} faculty members (${res.emailSentCount} emailed). Check email settings if some failed.`);
            if (res.emailWarnings?.length) console.warn('Bulk faculty email warnings:', res.emailWarnings);
          }
          if (res.errors && res.errors.length > 0) {
            toast.warning(`Some entries failed: ${res.errors.length} errors. Check console.`);
            console.error('Bulk upload errors:', res.errors);
          }
          setIsBulkOpen(false);
        }
      } catch (err) {
        toast.dismiss();
        toast.error('Failed to parse Excel file. Please use the sample format.');
      }
    };
    reader.readAsBinaryString(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const downloadSample = () => {
    const ws = XLSX.utils.json_to_sheet([
      {
        Name: 'John Doe',
        Email: 'john.doe@eduverse.edu',
        Phone: '1234567890',
        Designation: 'Assistant Professor',
        Specialization: 'Machine Learning',
        'Joining Date': '2024-01-01'
      }
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'SampleFaculty');
    XLSX.writeFile(wb, 'Faculty_Bulk_Upload_Sample.xlsx');
  };

  const filtered = faculty?.filter((f: any) => 
    f.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    f.designation.toLowerCase().includes(searchQuery.toLowerCase()) ||
    f.specialization.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Department Faculty Directory</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Faculty staff profiles, teaching designations, and academic specializations</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setIsBulkOpen(true)}>
            <Upload className="w-3.5 h-3.5" />
            Bulk Upload
          </Button>
          <Button size="sm" className="h-9 gap-1.5" onClick={() => setIsAddOpen(true)}>
            <UserPlus className="w-3.5 h-3.5" />
            Add Faculty
          </Button>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Filter by name, designation, or specialization..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 h-10 rounded-xl"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <Card key={i} className="border border-border/70 p-6 rounded-2xl">
              <div className="flex items-center gap-3 mb-4">
                <Skeleton className="w-11 h-11 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
              <Skeleton className="h-4 w-full mt-3" />
            </Card>
          ))}
        </div>
      ) : filtered?.length === 0 ? (
        <Card className="border border-border/70 rounded-2xl">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3">
              <UserCog className="w-6 h-6 text-muted-foreground" />
            </div>
            <h3 className="text-base font-semibold text-foreground">No faculty members found</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">Try modifying your search criteria or add a new faculty member.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered?.map((f: any) => (
            <Card key={f.id} className="relative border border-border/70 hover:border-border transition-all shadow-xs group cursor-pointer hover:shadow-sm" onClick={() => { setEditingFaculty({ ...f }); setIsEditOpen(true); }}>
              <CardContent className="p-5 md:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="w-11 h-11 rounded-xl border border-border/70 shrink-0">
                      <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                        {getInitials(f.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm text-foreground truncate group-hover:text-primary transition-colors">
                        {f.name}
                      </h3>
                      <p className="text-xs text-muted-foreground truncate">{f.designation}</p>
                      {isHodRecord(f) && <Badge variant="info" className="text-[10px] mt-1">HOD</Badge>}
                    </div>
                  </div>
                  <Badge variant={f.isActive ? "success" : "secondary"} className="text-[10px] shrink-0">
                    {f.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                
                <div className="pt-3 border-t border-border/50 space-y-2 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                    <span className="truncate font-mono text-[11px]">{f.email}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                    <span className="font-mono text-[11px]">{f.phone || 'N/A'}</span>
                  </div>
                  <div className="flex items-start gap-2 pt-1">
                    <BookOpen className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0 mt-0.5" />
                    <div className="flex flex-wrap gap-1">
                      {f.specialization ? f.specialization.split(',').map((spec: string) => (
                        <span key={spec} className="text-[10px] px-1.5 py-0.5 rounded-md bg-muted/60 border border-border/50 text-muted-foreground">
                          {spec.trim()}
                        </span>
                      )) : <span className="text-[10px]">General</span>}
                    </div>
                  </div>
                                </div>
              </CardContent>

            </Card>
          ))}
        </div>
      )}

      {/* Add Faculty Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Faculty</DialogTitle>
            <DialogDescription>
              Create a new faculty account for this department. They will receive an email with login credentials.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Full Name</Label>
              <Input placeholder="e.g. Dr. John Doe" value={newFaculty.name} onChange={e => setNewFaculty({...newFaculty, name: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label>Email Address</Label>
              <Input type="email" placeholder="faculty@eduverse.edu" value={newFaculty.email} onChange={e => setNewFaculty({...newFaculty, email: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label>Phone Number</Label>
              <Input type="tel" inputMode="numeric" maxLength={PHONE_DIGITS} placeholder="9876543210" value={newFaculty.phone} onChange={e => setNewFaculty({...newFaculty, phone: phoneInputValue(e.target.value)})} />
              <p className="text-[11px] text-muted-foreground">10 digits, numbers only.</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Designation</Label>
                <Input placeholder="Assistant Professor" value={newFaculty.designation} onChange={e => setNewFaculty({...newFaculty, designation: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label>Specialization</Label>
                <Input placeholder="Machine Learning" value={newFaculty.specialization} onChange={e => setNewFaculty({...newFaculty, specialization: e.target.value})} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddOpen(false)}>Cancel</Button>
            <Button onClick={() => addMutation.mutate()} disabled={addMutation.isPending || !newFaculty.name || !newFaculty.email}>
              {addMutation.isPending ? 'Adding...' : 'Add Faculty'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Edit Faculty Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Faculty</DialogTitle>
            <DialogDescription>
              Update the faculty member's profile details.
            </DialogDescription>
          </DialogHeader>
          {editingFaculty && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Full Name</Label>
                <Input value={editingFaculty.name} onChange={e => setEditingFaculty({...editingFaculty, name: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label>Phone Number</Label>
                <Input type="tel" inputMode="numeric" maxLength={PHONE_DIGITS} placeholder="9876543210" value={editingFaculty.phone || ''} onChange={e => setEditingFaculty({...editingFaculty, phone: phoneInputValue(e.target.value)})} />
                <p className="text-[11px] text-muted-foreground">10 digits, numbers only.</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Designation</Label>
                  <Input value={editingFaculty.designation} onChange={e => setEditingFaculty({...editingFaculty, designation: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <Label>Specialization</Label>
                  <Input value={editingFaculty.specialization} onChange={e => setEditingFaculty({...editingFaculty, specialization: e.target.value})} />
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex items-center sm:justify-between">
            {editingFaculty && isHodRecord(editingFaculty) ? <span /> : (
            <Button variant="destructive" type="button" onClick={async () => {
              if (confirm('Are you sure you want to delete this faculty member? This action cannot be undone.')) {
                toast.loading('Deleting faculty...');
                const res = await deleteFacultyAction(auth, editingFaculty.userId || editingFaculty.id);
                toast.dismiss();
                if (res.success) {
                  toast.success('Faculty deleted successfully');
                  setIsEditOpen(false);
                  queryClient.invalidateQueries({ queryKey: ['faculty', departmentId] });
                } else {
                  toast.error(res.error || 'Failed to delete faculty');
                }
              }
            }}>
              <Trash2 className="w-4 h-4 mr-2" />
              Delete Faculty
            </Button>
            )}
            <div className="flex items-center gap-2 mt-4 sm:mt-0">
              <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
              <Button onClick={() => editMutation.mutate()} disabled={editMutation.isPending}>
                {editMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Upload Dialog */}
      <Dialog open={isBulkOpen} onOpenChange={setIsBulkOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bulk Upload Faculty</DialogTitle>
            <DialogDescription>
              Upload an Excel (.xlsx) file to add multiple faculty members at once.
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-6 flex flex-col items-center justify-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
              <FileSpreadsheet className="w-8 h-8 text-primary" />
            </div>
            
            <p className="text-sm text-center text-muted-foreground max-w-[280px]">
              Please ensure your spreadsheet matches the required format before uploading.
            </p>

            <Button variant="outline" size="sm" onClick={downloadSample} className="gap-2">
              <Download className="w-4 h-4" />
              Download Sample .xlsx
            </Button>
            
            <div className="w-full mt-4 border-t border-border/50 pt-6">
              <Label htmlFor="file-upload" className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-border/80 rounded-xl cursor-pointer bg-muted/30 hover:bg-muted/50 transition-colors">
                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                  <Upload className="w-6 h-6 text-muted-foreground mb-2" />
                  <p className="text-sm font-semibold text-foreground">Click to select file</p>
                  <p className="text-xs text-muted-foreground mt-1">.xlsx, .xls</p>
                </div>
                <input 
                  id="file-upload" 
                  type="file" 
                  accept=".xlsx, .xls" 
                  className="hidden" 
                  ref={fileInputRef}
                  onChange={handleBulkUpload} 
                />
              </Label>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
