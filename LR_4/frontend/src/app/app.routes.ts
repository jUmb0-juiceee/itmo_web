import {Routes} from '@angular/router';
import {administrator, authenticated} from './core/auth/auth.guards';

export const routes: Routes = [
  {path: '', pathMatch: 'full', redirectTo: 'students'},
  {path: 'login', title: 'Вход — Лесной архив', loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent)},
  {path: 'register', title: 'Регистрация — Лесной архив', loadComponent: () => import('./pages/register/register.component').then(m => m.RegisterComponent)},
  {path: 'profile', canActivate: [authenticated], title: 'Профиль — Лесной архив', loadComponent: () => import('./pages/profile/profile.component').then(m => m.ProfileComponent)},
  {path: 'students', canActivateChild: [authenticated], children: [
      {path: '', pathMatch: 'full', title: 'Студенты — Лесной архив', loadComponent: () => import('./pages/students/students.component').then(m => m.StudentsComponent)},
      {path: 'new', canActivate: [administrator], title: 'Новый студент — Лесной архив', loadComponent: () => import('./pages/student-form/student-form.component').then(m => m.StudentFormComponent)},
    {path: ':isu', children: [
        {path: '', pathMatch: 'full', title: 'Досье студента — Лесной архив', loadComponent: () => import('./pages/student-detail/student-detail.component').then(m => m.StudentDetailComponent)},
        {path: 'edit', canActivate: [administrator], title: 'Редактирование — Лесной архив', loadComponent: () => import('./pages/student-form/student-form.component').then(m => m.StudentFormComponent)},
    ]},
  ]},
  {path: 'admin', canActivate: [administrator], title: 'Права администратора — Лесной архив', loadComponent: () => import('./pages/status/status.component').then(m => m.StatusComponent), data: {kind: 'admin'}},
  {path: 'forbidden', title: 'Нет доступа — Лесной архив', loadComponent: () => import('./pages/status/status.component').then(m => m.StatusComponent), data: {kind: 'forbidden'}},
  {path: 'connection', title: 'Нет подключения — Лесной архив', loadComponent: () => import('./pages/status/status.component').then(m => m.StatusComponent), data: {kind: 'connection'}},
  {path: '**', title: 'Страница не найдена — Лесной архив', loadComponent: () => import('./pages/status/status.component').then(m => m.StatusComponent), data: {kind: 'missing'}},
];
