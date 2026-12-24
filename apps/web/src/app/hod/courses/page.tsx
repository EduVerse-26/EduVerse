'use client';
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BookOpen, UserCircle, Plus, Search, Trash2, ChevronLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getHodCoursesAction, getCourseAllocationsAction, createCourseAction, allocateFacultyAction, removeAllocationAction, searchFacultyByEmailAction } from './actions';
import { getFacultyAction } from '../faculty/actions';

export default function CoursesPage() {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const departmentId = user?.departmentId || '';
  const queryClient = useQueryClient();

  // Navigation State
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedSemester, setSelectedSemester] = useState<number | null>(null);

  const [isAddCourseOpen, setIsAddCourseOpen] = useState(false);
  const [newCourse, setNewCourse] = useState({ name: '', code: '', credits: 3, description: '', semester: 1 });

  const [isManageOpen, setIsManageOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<any>(null);
  
  const [facultySource, setFacultySource] = useState('same'); // 'same' | 'other'
  const [selectedFacultyIds, setSelectedFacultyIds] = useState<string[]>([]);
  const [allocationDetails, setAllocationDetails] = useState({ batch: '2024', section: 'A' });
  
  const [searchEmail, setSearchEmail] = useState('');
  const [searchedFaculty, setSearchedFaculty] = useState<any>(null);

  const { data: courses, isLoading: coursesLoading } = useQuery({ 
    queryKey: ['hodCourses', departmentId], 
    queryFn: () => getHodCoursesAction(auth),
    enabled: !!departmentId && ready
  });

  const { data: allocations, isLoading: allocLoading } = useQuery({ 
    queryKey: ['hodAllocations', departmentId], 
    queryFn: () => getCourseAllocationsAction(auth),
    enabled: !!departmentId && ready
  });

  const { data: sameDeptFaculty } = useQuery({ 
    queryKey: ['faculty', departmentId], 
    queryFn: () => getFacultyAction(auth),
    enabled: !!departmentId && ready && isManageOpen && facultySource === 'same'
  });

  const addCourseMutation = useMutation({
    mutationFn: () => createCourseAction(auth, { ...newCourse, departmentId }),
    onSuccess: (res) => {
      if (res.success) {
        toast.success('Course created successfully');
        setIsAddCourseOpen(false);
        setNewCourse({ name: '', code: '', credits: 3, description: '', semester: selectedSemester || 1 });
        queryClient.invalidateQueries({ queryKey: ['hodCourses', departmentId] });
      } else {
        toast.error(res.error || 'Failed to create course');
      }
    }
  });

  const searchFacultyMutation = useMutation({
    mutationFn: () => searchFacultyByEmailAction(auth, searchEmail),
    onSuccess: (res) => {
      if (res.success) {
        setSearchedFaculty(res.faculty);
        toast.success('Faculty found!');
      } else {
        setSearchedFaculty(null);
        toast.error(res.error || 'Faculty not found');
      }
    }
  });

  const allocateMutation = useMutation({
    mutationFn: async () => {
      let fIds = facultySource === 'same' ? selectedFacultyIds : (searchedFaculty ? [searchedFaculty.id] : []);
      if (fIds.length === 0) throw new Error('No faculty selected');
      
      const promises = fIds.map(fId => 
        allocateFacultyAction(auth, {
          courseId: selectedCourse.id,
          facultyId: fId,
          section: allocationDetails.section,
          batch: allocationDetails.batch
        })
      );
      
      const results = await Promise.all(promises);
      const failed = results.find(r => !r.success);
      if (failed) throw new Error(failed.error || 'Some allocations failed');
      return true;
    },
    onSuccess: () => {
      toast.success('Allocations saved successfully');
      setSelectedFacultyIds([]);
      setSearchedFaculty(null);
      setSearchEmail('');
      queryClient.invalidateQueries({ queryKey: ['hodAllocations', departmentId] });
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to save allocations');
    }
  });

  const removeAllocationMutation = useMutation({
    mutationFn: (allocId: string) => removeAllocationAction(auth, allocId),
    onSuccess: (res) => {
      if (res.success) {
        toast.success('Allocation removed');
        queryClient.invalidateQueries({ queryKey: ['hodAllocations', departmentId] });
      } else {
        toast.error(res.error || 'Failed to remove');
      }
    }
  });

  const openManageAllocations = (course: any) => {
    setSelectedCourse(course);
    setFacultySource('same');
    setSelectedFacultyIds([]);
    setSearchedFaculty(null);
    setSearchEmail('');
    setIsManageOpen(true);
  };

  const courseAllocations = (courseId: string) => allocations?.filter((a: any) => a.courseId === courseId) || [];

  // --- RENDER HELPERS ---

  const renderYears = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
      {[1, 2, 3, 4].map(year => (
        <Card key={year} className="cursor-pointer hover:border-primary/50 hover:shadow-md transition-all group" onClick={() => setSelectedYear(year)}>
          <CardHeader className="text-center py-10 flex flex-col items-center justify-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <CardTitle className="text-2xl mb-1">{year}{year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'} Year</CardTitle>
              <CardDescription>View curriculum & assign courses</CardDescription>
            </div>
          </CardHeader>
        </Card>
      ))}
    </div>
  );

  const renderSemesters = () => {
    if (!selectedYear) return null;
    const s1 = (selectedYear - 1) * 2 + 1;
    const s2 = s1 + 1;
    
    return (
      <div className="mt-4 space-y-4">
        <Button variant="ghost" onClick={() => setSelectedYear(null)} className="text-muted-foreground hover:text-foreground -ml-4">
          <ChevronLeft className="w-4 h-4 mr-1" /> Back to Years
        </Button>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[s1, s2].map(sem => (
            <Card key={sem} className="cursor-pointer hover:border-primary/50 hover:shadow-md transition-all group" onClick={() => setSelectedSemester(sem)}>
              <CardHeader className="text-center py-10 flex flex-col items-center justify-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                  <span className="text-xl font-bold">{sem}</span>
                </div>
                <div>
                  <CardTitle className="text-2xl mb-1">Semester {sem}</CardTitle>
                  <CardDescription>Manage semester {sem} courses</CardDescription>
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      </div>
    );
  };

  const renderCourses = () => {
    if (!selectedSemester) return null;
    
    // We treat missing semester fields as Semester 1 to prevent orphaned courses, 
    // or filter strictly. Let's filter strictly.
    const filteredCourses = courses?.filter((c: any) => c.semester === selectedSemester) || [];
    
    return (
      <div className="mt-4 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <Button variant="ghost" onClick={() => setSelectedSemester(null)} className="text-muted-foreground hover:text-foreground -ml-4">
            <ChevronLeft className="w-4 h-4 mr-1" /> Back to Semester Selection
          </Button>
          
          <Button size="sm" className="h-9 gap-1.5" onClick={() => {
            setNewCourse({ name: '', code: '', credits: 3, description: '', semester: selectedSemester });
            setIsAddCourseOpen(true);
          }}>
            <Plus className="w-4 h-4" />
            Assign Course
          </Button>
        </div>

        <h3 className="text-xl font-bold">Semester {selectedSemester} Curriculum</h3>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {coursesLoading ? (
            <div className="col-span-full py-10 text-center text-sm text-muted-foreground">Loading courses...</div>
          ) : filteredCourses.length === 0 ? (
            <div className="col-span-full py-12 text-center text-sm text-muted-foreground bg-muted/20 border border-dashed rounded-xl">
              No courses assigned for Semester {selectedSemester}. Click "Assign Course" to add one.
            </div>
          ) : filteredCourses.map((course: any) => {
            const allocs = courseAllocations(course.id);
            
            return (
              <Card key={course.id} className="border border-border/70 hover:border-border transition-all shadow-xs flex flex-col justify-between">
                <CardHeader className="bg-muted/20 pb-4 border-b border-border/70 p-5">
                  <div className="flex justify-between items-start mb-2">
                    <Badge variant="outline" className="font-mono text-[10px] bg-background">
                      {course.code}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">
                      {course.credits} Credits
                    </Badge>
                  </div>
                  <CardTitle className="text-base font-semibold text-foreground leading-snug">{course.name}</CardTitle>
                  <CardDescription className="line-clamp-2 mt-1 text-xs">{course.description}</CardDescription>
                </CardHeader>
                <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                      <UserCircle className="w-3.5 h-3.5 text-primary" />
                      Faculty Allocation
                    </h4>
                    
                    {allocs.length > 0 ? (
                      <div className="space-y-2">
                        {allocs.map((alloc: any) => (
                          <div key={alloc.id} className="flex justify-between items-center text-xs p-2.5 rounded-xl bg-muted/40 border border-border/50">
                            <span className="font-medium text-foreground">{alloc.facultyName}</span>
                            <span className="text-muted-foreground font-mono text-[11px]">{alloc.batch} - Sec {alloc.section}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-4 text-center text-xs text-muted-foreground italic bg-muted/20 rounded-xl border border-dashed border-border/60">
                        No faculty assigned yet
                      </div>
                    )}
                  </div>
                  
                  <Button variant="outline" size="sm" className="w-full h-8 text-xs mt-auto" onClick={() => openManageAllocations(course)}>
                    Manage Allocations
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Course Allocation & Curriculum</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Manage departmental curriculum, credit weights, and faculty teaching assignments by semester</p>
      </div>

      {!selectedYear && renderYears()}
      {selectedYear && !selectedSemester && renderSemesters()}
      {selectedSemester && renderCourses()}

      {/* Add Course Dialog */}
      <Dialog open={isAddCourseOpen} onOpenChange={setIsAddCourseOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Course (Semester {newCourse.semester})</DialogTitle>
            <DialogDescription>Create a new course in your department curriculum.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Course Name</Label>
              <Input placeholder="e.g. Data Structures" value={newCourse.name} onChange={e => setNewCourse({...newCourse, name: e.target.value})} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Course Code</Label>
                <Input placeholder="CS301" value={newCourse.code} onChange={e => setNewCourse({...newCourse, code: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label>Credits</Label>
                <Input type="number" min="1" max="6" value={newCourse.credits} onChange={e => setNewCourse({...newCourse, credits: parseInt(e.target.value) || 3})} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Input placeholder="Brief description of the course" value={newCourse.description} onChange={e => setNewCourse({...newCourse, description: e.target.value})} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddCourseOpen(false)}>Cancel</Button>
            <Button onClick={() => addCourseMutation.mutate()} disabled={addCourseMutation.isPending || !newCourse.name || !newCourse.code}>
              {addCourseMutation.isPending ? 'Saving...' : 'Add Course'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Allocations Dialog */}
      <Dialog open={isManageOpen} onOpenChange={setIsManageOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Manage Allocations: {selectedCourse?.name}</DialogTitle>
            <DialogDescription>Assign multiple faculty to this course by department.</DialogDescription>
          </DialogHeader>
          
          <div className="py-4 space-y-6">
            {/* Current Allocations */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">Current Faculty Assigned</Label>
              <div className="space-y-2">
                {courseAllocations(selectedCourse?.id).length === 0 ? (
                  <p className="text-sm italic text-muted-foreground">None currently assigned.</p>
                ) : (
                  courseAllocations(selectedCourse?.id).map((alloc: any) => (
                    <div key={alloc.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/40 border text-sm">
                      <div>
                        <span className="font-medium">{alloc.facultyName}</span>
                        <span className="text-muted-foreground text-xs ml-2">({alloc.batch} - Sec {alloc.section})</span>
                      </div>
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10" 
                        onClick={() => {
                          if (confirm('Remove this allocation?')) removeAllocationMutation.mutate(alloc.id);
                        }}
                        disabled={removeAllocationMutation.isPending}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border-t pt-4 space-y-4">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">Add New Faculty Allocation</Label>
              
              <div className="flex gap-4">
                <div className="flex items-center space-x-2">
                  <input type="radio" id="r1" name="facultySource" value="same" checked={facultySource === 'same'} onChange={() => setFacultySource('same')} className="cursor-pointer" />
                  <Label htmlFor="r1" className="cursor-pointer">Same Department</Label>
                </div>
                <div className="flex items-center space-x-2">
                  <input type="radio" id="r2" name="facultySource" value="other" checked={facultySource === 'other'} onChange={() => setFacultySource('other')} className="cursor-pointer" />
                  <Label htmlFor="r2" className="cursor-pointer">Other Department</Label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-muted/20 p-3 rounded-lg border">
                <div className="space-y-1.5">
                  <Label className="text-xs">Batch Year</Label>
                  <Input className="h-8 text-sm" value={allocationDetails.batch} onChange={e => setAllocationDetails({...allocationDetails, batch: e.target.value})} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Section</Label>
                  <Input className="h-8 text-sm" value={allocationDetails.section} onChange={e => setAllocationDetails({...allocationDetails, section: e.target.value})} />
                </div>
              </div>

              {facultySource === 'same' ? (
                <div className="space-y-2 border rounded-lg p-3 max-h-[200px] overflow-y-auto">
                  {sameDeptFaculty?.length === 0 ? (
                    <p className="text-sm text-muted-foreground italic">No faculty found in your department.</p>
                  ) : (
                    sameDeptFaculty?.map((fac: any) => (
                      <div key={fac.userId || fac.id} className="flex items-center space-x-2 py-1">
                        <input 
                          type="checkbox"
                          id={`fac-${fac.userId || fac.id}`} 
                          checked={selectedFacultyIds.includes(fac.userId || fac.id)}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedFacultyIds([...selectedFacultyIds, fac.userId || fac.id]);
                            else setSelectedFacultyIds(selectedFacultyIds.filter(id => id !== (fac.userId || fac.id)));
                          }}
                          className="cursor-pointer rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        <Label htmlFor={`fac-${fac.userId || fac.id}`} className="text-sm cursor-pointer">{fac.name} <span className="text-muted-foreground text-xs font-normal">({fac.email})</span></Label>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-3 border rounded-lg p-3">
                  <div className="flex gap-2">
                    <Input placeholder="Enter faculty email address..." value={searchEmail} onChange={e => setSearchEmail(e.target.value)} className="h-9" />
                    <Button size="sm" className="h-9" onClick={() => searchFacultyMutation.mutate()} disabled={searchFacultyMutation.isPending || !searchEmail}>
                      {searchFacultyMutation.isPending ? '...' : <Search className="w-4 h-4" />}
                    </Button>
                  </div>
                  {searchedFaculty && (
                    <div className="p-3 bg-primary/5 rounded-lg border border-primary/20 flex justify-between items-center">
                      <div>
                        <p className="text-sm font-semibold">{searchedFaculty.full_name}</p>
                        <p className="text-xs text-muted-foreground">{searchedFaculty.email}</p>
                      </div>
                      <Badge variant="outline" className="bg-background">Selected</Badge>
                    </div>
                  )}
                </div>
              )}
              
              <Button 
                className="w-full" 
                onClick={() => allocateMutation.mutate()}
                disabled={allocateMutation.isPending || (facultySource === 'same' ? selectedFacultyIds.length === 0 : !searchedFaculty)}
              >
                {allocateMutation.isPending ? 'Assigning...' : 'Assign Faculty to Course'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
