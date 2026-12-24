import { mockUsers } from './mock-data';

export interface LocalAccount {
  id: string;
  email: string;
  name: string;
  password: string;
  role: 'admin' | 'hod' | 'faculty' | 'student';
  mustChangePassword: boolean;
  phone?: string;
  departmentId?: string;
  departmentName?: string;
}

// In-memory registry for local/offline testing
const localAccountsMap: Map<string, LocalAccount> = new Map();

// Initialize default admin accounts
localAccountsMap.set('admin@gmail.com', {
  id: 'usr-admin-1',
  email: 'admin@gmail.com',
  name: 'Dr. Rajesh Kumar',
  password: 'Admin@234',
  role: 'admin',
  mustChangePassword: false,
});

localAccountsMap.set('admin@eduverse.edu', {
  id: 'usr-admin-1',
  email: 'admin@eduverse.edu',
  name: 'Dr. Rajesh Kumar',
  password: 'Admin@234',
  role: 'admin',
  mustChangePassword: false,
});

export function registerLocalAccount(account: LocalAccount) {
  localAccountsMap.set(account.email.trim().toLowerCase(), account);
}

export function getLocalAccount(email: string): LocalAccount | undefined {
  return localAccountsMap.get(email.trim().toLowerCase());
}

export function updateLocalPassword(userId: string, newPassword: string): boolean {
  for (const [email, account] of localAccountsMap.entries()) {
    if (account.id === userId) {
      account.password = newPassword;
      account.mustChangePassword = false;
      localAccountsMap.set(email, account);

      const mockUser = mockUsers.find(u => u.id === userId || u.email.toLowerCase() === email.toLowerCase());
      if (mockUser) {
        mockUser.mustChangePassword = false;
      }
      return true;
    }
  }
  return false;
}

export function deleteLocalAccount(idOrEmail: string): boolean {
  for (const [email, account] of localAccountsMap.entries()) {
    if (account.id === idOrEmail || email.toLowerCase() === idOrEmail.toLowerCase()) {
      localAccountsMap.delete(email);
      return true;
    }
  }
  return false;
}

export function findLocalAccountById(id: string): LocalAccount | undefined {
  for (const account of localAccountsMap.values()) if (account.id === id) return account;
  return undefined;
}
