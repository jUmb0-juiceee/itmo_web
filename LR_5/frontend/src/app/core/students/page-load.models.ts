import type {User} from '../auth/auth.models';
import type {Student, StudentPage, StudentsQuery} from './student.models';
export interface PageData {
  status: number;
  user?: User;
  query?: StudentsQuery;
  list?: StudentPage;
  student?: Student;
  error?: string;
}
