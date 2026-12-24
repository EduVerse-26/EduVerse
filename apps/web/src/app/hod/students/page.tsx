'use client';
import React, { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { getInitials, phoneInputValue, PHONE_DIGITS } from '@eduverse/utils';
import { GraduationCap, Search, Mail, Phone, Upload, UserPlus, Trash2, Edit2, ChevronLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import * as XLSX from 'xlsx';
import { getStudentsAction, addStudentAction, addBulkStudentAction, deleteStudentAction, editStudentAction } from './actions';

export default function HodStudentsPage() {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const departmentId = user?.departmentId || '';
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Add/Edit Modals
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  
  const [newStudent, setNewStudent] = useState({ name: '', email: '', phone: '', rollNumber: '', section: 'A' });
  const [editingStudent, setEditingStudent] = useState<any>(null);

  const { data: allStudents, isLoading } = useQuery({
    queryKey: ['students', departmentId],
    queryFn: () => getStudentsAction(auth),
    enabled: !!departmentId && ready
  });

  const addMutation = useMutation({
    mutationFn: () => addStudentAction(auth, { ...newStudent, departmentId, academicYear: selectedYear || 1 }),
    onSuccess: (res) => {
      if (res.success) {
        if (res.emailResult?.success && res.emailResult?.mode !== 'development') {
          toast.success('Student added successfully and credentials emailed!');
        } else if (res.emailResult?.mode === 'development') {
          toast.warning('Student added, but email was simulated (SMTP not configured).');
        } else {
          toast.warning(`Student added, but email failed: ${res.emailResult?.error || 'Unknown error'}`);
        }
        if (res.password && (!res.emailResult?.success || res.emailResult?.mode === 'development')) {
          toast.info(`Temporary password: ${res.password}`);
        }
        setIsAddOpen(false);
        setNewStudent({ name: '', email: '', phone: '', rollNumber: '', section: 'A' });
        queryClient.invalidateQueries({ queryKey: ['students', departmentId] });
      } else {
        toast.error(res.error || 'Failed to add student');
      }
    }
  });

  const editMutation = useMutation({
    mutationFn: () => editStudentAction(auth, {
      userId: editingStudent.userId || editingStudent.id,
      name: editingStudent.name,
      phone: editingStudent.phone,
      rollNumber: editingStudent.rollNumber,
      academicYear: editingStudent.academicYear,
      section: editingStudent.section
    }),
    onSuccess: (res) => {
      if (res.success) {
        toast.success('Student updated successfully!');
        setIsEditOpen(false);
        setEditingStudent(null);
        queryClient.invalidateQueries({ queryKey: ['students', departmentId] });
      } else {
        toast.error(res.error || 'Failed to update student');
      }
    }
  });

  
  const downloadSampleExcel = () => {
    const data = [
      {
        "Name": "Alice Johnson",
        "Email": "alice.j@example.com",
        "Phone": "9876543210",
        "Roll Number": "24CS101",
        "Section": "A",
        "Academic Year": selectedYear || 1
      },
      {
        "Name": "Bob Smith",
        "Email": "bob.smith@example.com",
        "Phone": "9876543211",
        "Roll Number": "24CS102",
        "Section": "A",
        "Academic Year": selectedYear || 1
      }
    ];
    
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{wch: 20}, {wch: 25}, {wch: 15}, {wch: 15}, {wch: 10}, {wch: 15}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Students");
    XLSX.writeFile(wb, `Sample_Students_Year_${selectedYear || 1}.xlsx`);
  };

  const handleBulkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

        toast.loading('Uploading student data...');
        const plainData = JSON.parse(JSON.stringify(data));
        // Force the uploaded students into the currently selected academic year if not provided in sheet
        const mappedData = plainData.map((d: any) => ({
          ...d,
          'Academic Year': d['Academic Year'] || d.Year || d.year || selectedYear || 1
        }));
        
        const res = await addBulkStudentAction(auth, mappedData);
        toast.dismiss();
        
        if (res.success) {
          queryClient.invalidateQueries({ queryKey: ['students', departmentId] });
          if (res.emailSentCount === res.successCount) {
            toast.success(`Successfully added ${res.successCount} students! Emails sent.`);
          } else {
            toast.warning(`Added ${res.successCount} students (${res.emailSentCount} emailed). Check email settings if some failed.`);
            if (res.emailWarnings?.length) console.warn('Bulk student email warnings:', res.emailWarnings);
          }
          if (res.errors?.length) {
            toast.warning(`Some entries failed: ${res.errors.length} errors. Check console.`);
            console.error('Bulk upload errors:', res.errors);
          }
          setIsBulkOpen(false);
        } else {
          toast.error('Bulk upload failed.');
        }
      } catch (error) {
        toast.dismiss();
        toast.error('Failed to parse Excel file.');
      }
    };
    reader.readAsBinaryString(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const renderYears = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
      {[1, 2, 3, 4].map(year => {
        const studentCount = allStudents?.filter((s: any) => s.academicYear === year).length || 0;
        
        return (
          <Card key={year} className="cursor-pointer hover:border-primary/50 hover:shadow-md transition-all group" onClick={() => setSelectedYear(year)}>
            <CardHeader className="text-center py-10 flex flex-col items-center justify-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                <GraduationCap className="w-7 h-7" />
              </div>
              <div>
                <CardTitle className="text-2xl mb-1">{year}{year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'} Year</CardTitle>
                <CardDescription>{studentCount} Students Enrolled</CardDescription>
              </div>
            </CardHeader>
          </Card>
        );
      })}
    </div>
  );

  const renderStudents = () => {
    if (!selectedYear) return null;

    const filtered = allStudents?.filter((s: any) => s.academicYear === selectedYear && (
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      s.rollNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.section.toLowerCase().includes(searchQuery.toLowerCase())
    )) || [];

    return (
      <div className="space-y-6 mt-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <Button variant="ghost" onClick={() => setSelectedYear(null)} className="text-muted-foreground hover:text-foreground -ml-4">
            <ChevronLeft className="w-4 h-4 mr-1" /> Back to Academic Years
          </Button>

          <div className="flex gap-2 w-full sm:w-auto">
            <Button variant="outline" size="sm" className="h-9" onClick={() => setIsBulkOpen(true)}>
              <Upload className="w-4 h-4 mr-2" />
              Bulk Upload
            </Button>
            <Button size="sm" className="h-9" onClick={() => setIsAddOpen(true)}>
              <UserPlus className="w-4 h-4 mr-2" />
              Add Student
            </Button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row justify-between gap-4 items-center">
          <h3 className="text-xl font-bold">{selectedYear}{selectedYear === 1 ? 'st' : selectedYear === 2 ? 'nd' : selectedYear === 3 ? 'rd' : 'th'} Year Students</h3>
          
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Filter by name, roll number, or section..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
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
                <div className="space-y-2">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </Card>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground bg-muted/20 border border-dashed rounded-xl">
            No students found in this academic year.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((s: any) => (
              <Card key={s.userId || s.id} className="relative border border-border/70 hover:border-border transition-all shadow-xs group cursor-pointer hover:shadow-sm" onClick={() => {
                setEditingStudent({...s});
                setIsEditOpen(true);
              }}>
                <CardContent className="p-5 md:p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="w-11 h-11 rounded-xl border border-border/50">
                        <AvatarFallback className="bg-primary/5 text-primary font-medium">
                          {getInitials(s.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <h3 className="font-semibold text-foreground truncate">{s.name}</h3>
                        <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                          Roll: {s.rollNumber} • Sec {s.section}
                        </p>
                      </div>
                    </div>
                    {s.isActive ? (
                      <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 hover:text-emerald-700 border-emerald-500/20 text-[10px]">
                        Active
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">Inactive</Badge>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                      <Mail className="w-3.5 h-3.5" />
                      <span className="truncate">{s.email}</span>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                      <Phone className="w-3.5 h-3.5" />
                      <span>{s.phone || 'Not provided'}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Student Directory</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Manage academic batches, student profiles, and portal access credentials</p>
      </div>

      {!selectedYear && renderYears()}
      {selectedYear && renderStudents()}

      {/* Add Student Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Student (Year {selectedYear})</DialogTitle>
            <DialogDescription>
              Create a student account. They will receive an email with their temporary password.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Full Name</Label>
              <Input placeholder="John Doe" value={newStudent.name} onChange={e => setNewStudent({...newStudent, name: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label>Email Address</Label>
              <Input type="email" placeholder="john@example.com" value={newStudent.email} onChange={e => setNewStudent({...newStudent, email: e.target.value})} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Phone Number</Label>
                <Input type="tel" inputMode="numeric" maxLength={PHONE_DIGITS} placeholder="9876543210" value={newStudent.phone} onChange={e => setNewStudent({...newStudent, phone: phoneInputValue(e.target.value)})} />
                <p className="text-[11px] text-muted-foreground">10 digits, numbers only.</p>
              </div>
              <div className="space-y-2">
                <Label>Section</Label>
                <Input placeholder="A" value={newStudent.section} onChange={e => setNewStudent({...newStudent, section: e.target.value})} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Roll Number</Label>
              <Input placeholder="21CS101" value={newStudent.rollNumber} onChange={e => setNewStudent({...newStudent, rollNumber: e.target.value})} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddOpen(false)}>Cancel</Button>
            <Button onClick={() => addMutation.mutate()} disabled={addMutation.isPending || !newStudent.name || !newStudent.email}>
              {addMutation.isPending ? 'Saving...' : 'Add Student'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Student Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Student</DialogTitle>
            <DialogDescription>Update student profile details.</DialogDescription>
          </DialogHeader>
          {editingStudent && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Full Name</Label>
                <Input value={editingStudent.name} onChange={e => setEditingStudent({...editingStudent, name: e.target.value})} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Phone Number</Label>
                  <Input type="tel" inputMode="numeric" maxLength={PHONE_DIGITS} placeholder="9876543210" value={editingStudent.phone || ''} onChange={e => setEditingStudent({...editingStudent, phone: phoneInputValue(e.target.value)})} />
                  <p className="text-[11px] text-muted-foreground">10 digits, numbers only.</p>
                </div>
                <div className="space-y-2">
                  <Label>Section</Label>
                  <Input value={editingStudent.section} onChange={e => setEditingStudent({...editingStudent, section: e.target.value})} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Roll Number</Label>
                  <Input value={editingStudent.rollNumber} onChange={e => setEditingStudent({...editingStudent, rollNumber: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <Label>Academic Year</Label>
                  <Input type="number" min="1" max="4" value={editingStudent.academicYear} onChange={e => setEditingStudent({...editingStudent, academicYear: parseInt(e.target.value) || 1})} />
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex items-center sm:justify-between">
            <Button variant="destructive" type="button" onClick={async () => {
              if (confirm('Are you sure you want to delete this student? This action cannot be undone.')) {
                toast.loading('Deleting student...');
                const res = await deleteStudentAction(auth, editingStudent.userId || editingStudent.id);
                toast.dismiss();
                if (res.success) {
                  toast.success('Student deleted successfully');
                  setIsEditOpen(false);
                  queryClient.invalidateQueries({ queryKey: ['students', departmentId] });
                } else {
                  toast.error(res.error || 'Failed to delete student');
                }
              }
            }}>
              <Trash2 className="w-4 h-4 mr-2" />
              Delete
            </Button>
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
            <DialogTitle>Bulk Upload Students (Year {selectedYear})</DialogTitle>
            <DialogDescription>
              Upload an Excel (.xlsx) file containing student data. 
              Required columns: Name, Email, Roll Number. Optional: Phone, Section.
              Accounts will be created and temporary passwords will be emailed automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="py-6 flex flex-col items-center justify-center border-2 border-dashed rounded-lg border-muted-foreground/25 bg-muted/5">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-4">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium mb-1">Select an Excel file to upload</p>
            <p className="text-xs text-muted-foreground mb-4">.xlsx or .xls up to 5MB</p>
            <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
              Choose File
            </Button>
            <input 
              type="file" 
              accept=".xlsx, .xls" 
              className="hidden" 
              ref={fileInputRef}
              onChange={handleBulkUpload} 
            />
            
            <div className="mt-6 text-center border-t pt-4">
              <p className="text-xs text-muted-foreground mb-2">Need a template to get started?</p>
              <Button variant="outline" size="sm" className="h-8 text-xs bg-primary/5 hover:bg-primary/10 text-primary border-primary/20" onClick={downloadSampleExcel}>
                Download Sample Excel for Year {selectedYear}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Ensure the icon is available by adding a quick component if missing from lucide-react import
function FileSpreadsheet(props: any) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M8 13h2" />
      <path d="M8 17h2" />
      <path d="M14 13h2" />
      <path d="M14 17h2" />
    </svg>
  );
}
