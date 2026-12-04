export const DEFAULT_STUDENT_SORT = 'isu,asc';

export interface Student {
  isu: number;
  fio: string;
  group: string;
  dorm: number | null;
  room: number | null;
  date: string | null;
  isForeigner: boolean;
  notes: string;
}

export interface StudentPage {
  data: Student[];
  pagination: {page: number; limit: number; total: number; total_pages: number; has_next: boolean; has_prev: boolean};
}

export type StudentPayload = Student;

export interface StudentFilters {
  isu?: number;
  fio?: string;
  group?: string;
  dorm?: number;
  room?: number;
  date?: string;
  isForeigner?: boolean;
  notes?: string;
}

export interface StudentsQuery {
  filters: StudentFilters;
  search: string;
  sort: string;
  page: number;
  limit: number;
}
