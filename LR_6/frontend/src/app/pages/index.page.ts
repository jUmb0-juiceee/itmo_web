import {Component, inject} from '@angular/core';
import {Router} from '@angular/router';
@Component({template: ''})
export default class IndexPage { constructor() { void inject(Router).navigateByUrl('/students'); } }
