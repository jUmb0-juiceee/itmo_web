import {afterNextRender, Component, ElementRef, input, OnDestroy, output, viewChild} from '@angular/core';
import {Student} from '../../core/students/student.models';

@Component({
  selector: 'app-delete-dialog',
  template: `
    <dialog #dialog aria-labelledby="delete-title" (cancel)="cancelDialog($event)">
      <h2 id="delete-title">Удалить студента?</h2>
      <p>{{ student().fio }} · ИСУ {{ student().isu }}</p>
      <p class="muted">Запись будет удалена из архива.</p>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      <div class="form-actions">
        <button autofocus class="secondary" [disabled]="pending()" (click)="cancel.emit()">Отмена</button>
        <button class="danger" [disabled]="pending()" (click)="confirm.emit()">{{ pending() ? 'Удаляем…' : 'Удалить' }}</button>
      </div>
    </dialog>
  `,
})
export class DeleteDialogComponent implements OnDestroy {
  readonly student = input.required<Student>();
  readonly pending = input(false);
  readonly error = input('');
  readonly cancel = output<void>();
  readonly confirm = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() { afterNextRender(() => this.dialog().nativeElement.showModal()); }
  ngOnDestroy(): void { this.dialog().nativeElement.close?.(); }
  cancelDialog(event: Event): void {
    event.preventDefault();
    if (!this.pending()) this.cancel.emit();
  }
}
