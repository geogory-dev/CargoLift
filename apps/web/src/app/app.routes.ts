import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/landing').then((m) => m.LandingPage) },
  { path: 'overview', loadComponent: () => import('./pages/overview').then((m) => m.OverviewPage) },
  { path: 'explore', loadComponent: () => import('./pages/explore').then((m) => m.ExplorePage) },
  { path: 'flights', loadComponent: () => import('./pages/flights').then((m) => m.FlightsPage) },
  { path: 'live', loadComponent: () => import('./pages/live').then((m) => m.LivePage) },
  { path: 'alerts', loadComponent: () => import('./pages/alerts').then((m) => m.AlertsPage) },
  { path: 'analyst', loadComponent: () => import('./pages/analyst').then((m) => m.AnalystPage) },
  { path: 'admin', loadComponent: () => import('./pages/admin').then((m) => m.AdminPage) },
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage) },
];
