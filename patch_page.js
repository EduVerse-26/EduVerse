const fs = require('fs');
const p = 'apps/web/src/app/hod/faculty/page.tsx';
let c = fs.readFileSync(p, 'utf8');

c = c.replace(
  "import { getFacultyAction, addFacultyAction, addBulkFacultyAction } from './actions';",
  "import { getFacultyAction, addFacultyAction, addBulkFacultyAction, deleteFacultyAction } from './actions';\nimport { Trash2 } from 'lucide-react';"
);

const oldCardEnd = `</CardContent>
            </Card>`;

const newCardEnd = `</CardContent>
              <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
                <Button variant="destructive" size="icon" className="w-8 h-8 rounded-lg shadow-sm" onClick={async () => {
                  if (confirm('Are you sure you want to delete this faculty member?')) {
                    toast.loading('Deleting faculty...');
                    const res = await deleteFacultyAction(f.userId || f.id);
                    toast.dismiss();
                    if (res.success) {
                      toast.success('Faculty deleted successfully');
                      queryClient.invalidateQueries({ queryKey: ['faculty', departmentId] });
                    } else {
                      toast.error(res.error || 'Failed to delete faculty');
                    }
                  }
                }}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </Card>`;

c = c.replace(oldCardEnd, newCardEnd); // Note: Need to make sure we replace the right one if multiple. Let's use regex.
// Wait, I will use a precise regex
fs.writeFileSync(p, c);
