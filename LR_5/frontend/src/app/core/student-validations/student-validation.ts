import {AbstractControl, ValidationErrors} from '@angular/forms';

export function integer(control: AbstractControl): ValidationErrors | null {
  return control.value === null || Number.isInteger(control.value) ? null : {integer: true};
}

export function calendarDate(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value;
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '2000-01-01' || value > '9999-12-31') return {calendar: true};
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? null : {calendar: true};
}

export function notesLength(control: AbstractControl<string>): ValidationErrors | null {
  return [...control.value.trim()].length <= 500 ? null : {notesLength: true};
}

export function settlement(control: AbstractControl): ValidationErrors | null {
  const values = ['dorm', 'room', 'date'].map(name => control.get(name)?.value);
  const filled = values.filter(value => value !== null && value !== '').length;
  return filled === 0 || filled === 3 ? null : {settlement: true};
}

export function calendarLabel(value: string | null): string {
  return value ? value.split('-').reverse().join('.') : '—';
}
