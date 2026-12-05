import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Docs Assistant',
    loadComponent: () => import('./features/chat/chat.page').then((m) => m.ChatPage),
  },
  {
    path: 'sources',
    title: 'Sources and licence - Docs Assistant',
    loadComponent: () => import('./features/sources/sources.page').then((m) => m.SourcesPage),
  },
  { path: '**', redirectTo: '' },
];
