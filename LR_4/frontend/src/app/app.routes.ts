import {Routes} from '@angular/router';
import {administrator, authenticated} from './core/auth.guards';

export const routes: Routes = [
  {path: '', pathMatch: 'full', redirectTo: 'students'},
  {path: 'login', title: 'Вход — Лесной архив', loadComponent: () => import('./pages/login.component').then(m => m.LoginComponent)},
  {path: 'register', title: 'Регистрация — Лесной архив', loadComponent: () => import('./pages/register.component').then(m => m.RegisterComponent)},
  {path: 'profile', canActivate: [authenticated], title: 'Профиль — Лесной архив', loadComponent: () => import('./pages/profile.component').then(m => m.ProfileComponent)},
  {path: 'students', canActivate: [authenticated], title: 'Студенты — Лесной архив', loadComponent: () => import('./pages/students.component').then(m => m.StudentsComponent)},
  {path: 'students/new', canActivate: [administrator], title: 'Новый студент — Лесной архив', loadComponent: () => import('./pages/student-form.component').then(m => m.StudentFormComponent)},
  {path: 'students/:isu/edit', canActivate: [administrator], title: 'Редактирование — Лесной архив', loadComponent: () => import('./pages/student-form.component').then(m => m.StudentFormComponent)},
  {path: 'students/:isu', canActivate: [authenticated], title: 'Досье студента — Лесной архив', loadComponent: () => import('./pages/student-detail.component').then(m => m.StudentDetailComponent)},
  {path: 'admin', canActivate: [administrator], title: 'Права администратора — Лесной архив', loadComponent: () => import('./pages/status.component').then(m => m.StatusComponent), data: {kind: 'admin'}},
  {path: 'forbidden', title: 'Нет доступа — Лесной архив', loadComponent: () => import('./pages/status.component').then(m => m.StatusComponent), data: {kind: 'forbidden'}},
  {path: 'connection', title: 'Нет подключения — Лесной архив', loadComponent: () => import('./pages/status.component').then(m => m.StatusComponent), data: {kind: 'connection'}},
  {path: '**', title: 'Страница не найдена — Лесной архив', loadComponent: () => import('./pages/status.component').then(m => m.StatusComponent), data: {kind: 'missing'}},
];
