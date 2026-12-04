import {Component, DestroyRef, computed, inject, signal} from '@angular/core';
import {ImportMode, ImportRowReport, ImportStatus, StudentCsvImport} from '../../core/realtime/import-students-csv';
import {RealtimeStore} from '../../core/realtime/realtime.store';

@Component({
  selector: 'app-csv-import',
  styles: `
    :host {
      display: grid;
      gap: 1rem;
      min-width: 0;
      margin-block: 1.5rem;
      padding-block: 1.25rem;
      border-block: 1px solid var(--line);
    }

    h2, p, ul {
      margin: 0;
    }

    .intro, .field, .import-report {
      display: grid;
      gap: .4rem;
      min-width: 0;
    }

    .checkbox-field {
      justify-self: start;
    }

    .checkbox-field input {
      flex: 0 0 auto;
      margin: 0;
      padding: 0;
    }

    input[type='file']::file-selector-button {
      margin-inline-end: .6rem;
      padding: .3rem .6rem;
      border: 1px solid var(--line);
      border-radius: .4rem;
      background: #234536;
      color: var(--ink);
      font: inherit;
    }

    button {
      justify-self: start;
    }

    details {
      padding: .65rem .85rem;
      border: 1px solid var(--line);
      border-radius: .65rem;
      overflow-wrap: anywhere;
    }

    summary {
      color: var(--gold);
      cursor: pointer;
    }

    details ul {
      margin-block-start: .4rem;
      padding-inline-start: 1.25rem;
    }

    @media (max-width: 600px) {
      button {
        justify-self: stretch;
      }
    }
  `,
  template: `
    <div class="intro">
      <h2>Импорт студентов</h2>
      <p class="muted">CSV в UTF-8 с разделителем-запятой. До 500 записей и 1 МБ.</p>
    </div>
    <div class="field">
      <label for="student-csv">Файл CSV</label>
      <input id="student-csv" type="file" accept=".csv,text/csv" [disabled]="busy()"
             (change)="selectFile($event)">
    </div>
    <label class="checkbox-field">
      <input type="checkbox" [disabled]="busy()" (change)="setExportFormat($event)">
      <span>Файл выгружен из приложения</span>
    </label>
    <button type="button" class="secondary" [disabled]="!file() || !realtime.connected() || busy()"
            (click)="preview()">Предпросмотр CSV</button>
    @if (report().length > 0) {
      <div class="import-report">
        <p>{{ summary() }}</p>
        <details>
          <summary>Отчёт по строкам</summary>
          <ul>
            @for (row of report(); track row.rowNumber) {
              <li>
                Строка {{ row.rowNumber }}@if (row.isu) { · ИСУ {{ row.isu }} } · {{ labels[row.status] }}
                @if (row.error) { · {{ row.error }} }
              </li>
            }
          </ul>
        </details>
      </div>
    }
    @if (previewReady() && !finished()) {
      <div class="field">
        <label for="import-mode">Если ИСУ уже есть в базе</label>
        <select id="import-mode" [value]="mode()" [disabled]="importStarted() || busy()" (change)="setMode($event)">
          <option value="skip">Пропустить запись</option>
          <option value="update">Обновить запись</option>
        </select>
      </div>
      <button type="button" class="primary"
              [disabled]="!canApply() || !realtime.connected() || busy()"
              (click)="apply()">{{ importStarted() ? 'Продолжить импорт' : 'Подтвердить импорт' }}</button>
    }
    @if (feedback()) {
      <p class="notice" role="status">{{ feedback() }}</p>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
  `,
})
export class CsvImportComponent {
  private readonly controller = new AbortController();
  private job?: StudentCsvImport;
  private exportFormat = false;
  readonly realtime = inject(RealtimeStore);
  readonly file = signal<File | undefined>(undefined);
  readonly mode = signal<ImportMode>('skip');
  readonly busy = signal(false);
  readonly previewReady = signal(false);
  readonly importStarted = signal(false);
  readonly finished = signal(false);
  readonly feedback = signal('');
  readonly error = signal('');
  readonly report = signal<ImportRowReport[]>([]);
  readonly labels: Record<ImportStatus, string> = {
    new: 'Новая запись',
    existing: 'Уже есть в базе',
    invalid: 'Ошибка данных',
    created: 'Создано',
    updated: 'Обновлено',
    skipped: 'Пропущено',
    conflict: 'Конфликт',
  };
  readonly canApply = computed(() => this.importStarted() || this.report().some(row =>
    row.status === 'new' || (row.status === 'existing' && this.mode() === 'update')));
  readonly summary = computed(() => {
    const counts = new Map<ImportStatus, number>();
    for (const row of this.report()) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    return [...counts].map(([status, count]) => `${this.labels[status]} · ${count}`).join(', ');
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller.abort());
  }

  selectFile(event: Event): void {
    this.file.set((event.target as HTMLInputElement).files?.[0]);
    this.reset();
  }

  setExportFormat(event: Event): void {
    this.exportFormat = (event.target as HTMLInputElement).checked;
    this.reset();
  }

  setMode(event: Event): void {
    this.mode.set((event.target as HTMLSelectElement).value === 'update' ? 'update' : 'skip');
  }

  async preview(): Promise<void> {
    const file = this.file();
    if (!file || this.busy()) return;
    this.reset();
    this.busy.set(true);
    this.feedback.set('Загружаем CSV и проверяем записи…');
    try {
      const job = await StudentCsvImport.upload(
        this.realtime.importChannel(), file, this.exportFormat, this.controller.signal,
      );
      this.job = job;
      await job.loadPreview(this.controller.signal, () => {
        this.report.set([...job.preview]);
        this.feedback.set(`Проверено ${job.preview.length} из ${job.total} записей.`);
      });
      this.previewReady.set(true);
    } catch (error) {
      this.error.set(this.errorMessage(error));
    } finally {
      this.busy.set(false);
      this.feedback.set('');
    }
  }

  async apply(): Promise<void> {
    const job = this.job;
    if (!job || this.busy() || this.finished() || !this.canApply()) return;
    this.error.set('');
    if (!job.connected) {
      this.error.set('Соединение было прервано. Загрузи файл для нового предпросмотра.');
      return;
    }
    this.busy.set(true);
    this.importStarted.set(true);
    this.feedback.set('Импортируем записи…');
    try {
      await job.apply(this.mode(), this.controller.signal, () => {
        this.report.set([...job.applied]);
        this.feedback.set(`Обработано ${job.applied.length} из ${job.total} записей.`);
      });
      this.finished.set(true);
      this.feedback.set('Импорт завершён.');
    } catch (error) {
      const next = job.connected ? 'Импорт можно продолжить.' : 'Сделай новый предпросмотр перед повторным импортом.';
      this.error.set(`${this.errorMessage(error)} Часть записей могла сохраниться. ${next}`);
      this.feedback.set('');
    } finally {
      this.busy.set(false);
    }
  }

  private reset(): void {
    this.job = undefined;
    this.mode.set('skip');
    this.previewReady.set(false);
    this.importStarted.set(false);
    this.finished.set(false);
    this.report.set([]);
    this.feedback.set('');
    this.error.set('');
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Не удалось обработать CSV.';
  }
}
