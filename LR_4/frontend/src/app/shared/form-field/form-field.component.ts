import {Component, input} from '@angular/core';
import {FormControl, ReactiveFormsModule} from '@angular/forms';

@Component({
  selector: 'app-form-field',
  imports: [ReactiveFormsModule],
  template: `
    <label [for]="name()">{{ label() }}</label>
    @if (multiline()) {
      <textarea [id]="name()" [name]="name()" [formControl]="control()" rows="4"
        [attr.aria-invalid]="!!error() || (control().touched && control().invalid)"
        [attr.aria-describedby]="name() + '-error'"></textarea>
    } @else if (type() === 'number') {
      <input [id]="name()" [name]="name()" type="number" [formControl]="control()"
        [attr.aria-invalid]="!!error() || (control().touched && control().invalid)"
        [attr.aria-describedby]="name() + '-error'" [attr.min]="min()" [attr.max]="max()" [attr.step]="step()">
    } @else {
      <input [id]="name()" [name]="name()" [type]="type()" [autocomplete]="autocomplete()"
        [formControl]="control()" [attr.aria-invalid]="!!error() || (control().touched && control().invalid)"
        [attr.aria-describedby]="name() + '-error'" [attr.maxlength]="maxlength()"
        [attr.min]="min()" [attr.max]="max()" [attr.step]="step()">
    }
    <span class="field-error" [id]="name() + '-error'" aria-live="polite">
      @if (error()) { {{ error() }} }
      @else if (control().touched) {
        @if (control().hasError('required')) { Заполните поле. }
        @else if (control().hasError('email')) { Укажите корректный email. }
        @else if (control().hasError('minlength')) { Слишком короткое значение. }
        @else if (control().hasError('pattern')) { {{ patternMessage() }} }
        @else if (control().hasError('password')) { Пароль должен содержать от 8 символов и не больше 72 байт UTF-8. }
        @else if (control().hasError('min')) { Минимальное значение — {{ control().errors?.['min'].min }}. }
        @else if (control().hasError('max')) { Максимальное значение — {{ control().errors?.['max'].max }}. }
        @else if (control().hasError('maxlength')) { Максимум {{ control().errors?.['maxlength'].requiredLength }} символов. }
        @else if (control().hasError('integer')) { Укажите целое число. }
        @else if (control().hasError('calendar')) { Укажите дату от 01.01.2000 до 31.12.9999. }
        @else if (control().hasError('notesLength')) { Максимум 500 символов. }
      }
    </span>
  `,
})
export class FormFieldComponent<T = string> {
  readonly control = input.required<FormControl<T>>();
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly type = input('text');
  readonly autocomplete = input('off');
  readonly error = input('');
  readonly maxlength = input<number | null>(null);
  readonly min = input<string | number | null>(null);
  readonly max = input<string | number | null>(null);
  readonly step = input<number | null>(null);
  readonly multiline = input(false);
  readonly patternMessage = input('Допустимы латинские буквы, цифры, _, . и -. Первый символ — буква, цифра или _.');
}
