// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { HttpEvent, HttpEventType } from '@angular/common/http';
import { Component, Input, OnChanges, OnInit, SimpleChanges, ViewChild } from '@angular/core';
import { faFile } from '@fortawesome/free-solid-svg-icons';
import { defer, EMPTY, Subject } from 'rxjs';
import { catchError, debounceTime, filter, finalize, mergeMap, tap } from 'rxjs/operators';
import { FileService } from '../api/file.service';
import { IsoSelectorComponent } from '../iso-selector/iso-selector.component';

@Component({
    selector: 'app-iso-manager',
    templateUrl: './iso-manager.component.html',
    styleUrls: ['./iso-manager.component.scss'],
    standalone: false
})
export class IsoManagerComponent implements OnInit, OnChanges {
  @Input() guid = '';
  @Input() canDelete = false;
  @Input() showWorkspaceContext = false;
  @ViewChild('selector') selector!: IsoSelectorComponent;
  drops = new Subject<File[]>();
  pending: FileProgress[] = [];
  finished$ = new Subject<boolean>();

  faFile = faFile;

  constructor(
    api: FileService
  ) {

    this.drops.pipe(
      mergeMap((list: File[]) => list),
      // A file's row shows only in the list of the workspace it is uploading to.
      mergeMap((f: File) => defer(() => {
        const guid = this.guid;
        return api.uploadIso(guid, f).pipe(
          filter(() => guid === this.guid),
          tap((e: HttpEvent<any>) => this.progress(e, f)),
          finalize(() => { if (guid === this.guid) { this.progressEnd(f); } }),
          // Caught per file, so a failed upload is marked and later files still upload.
          catchError((err: Error) => {
            if (guid === this.guid) { this.markFailed(f, err); }
            return EMPTY;
          })
        );
      }), 3),
    ).subscribe();

    this.finished$.pipe(
      debounceTime(2000)
    ).subscribe(() => this.selector.refresh(true));
  }

  ngOnInit(): void {
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.guid){
      this.pending = [];
    }
  }

  progressEnd(f: File): void {
    const item = this.pending.find(i => i.name === f.name);
    if (!!item) {
      item.progress = 0;
      this.finished$.next(true);
    }
  }

  progress(e: HttpEvent<any>, f: File): void {
    if (e.type !== HttpEventType.UploadProgress) { return; }
    this.setRow(f, Math.ceil(e.loaded / (e.total || e.loaded) * 100));
  }

  markFailed(f: File, error: Error): void {
    this.setRow(f, 0, error);
  }

  // Updates the file's row, adding it if it isn't listed yet. Progress clears an earlier failure.
  private setRow(f: File, progress: number, error?: Error): void {
    const item = this.pending.find(i => i.name === f.name);
    if (!!item) {
      item.progress = progress;
      item.error = error;
    } else {
      this.pending.push({ name: f.name, progress, error });
    }
  }

  onDrop(files: File[]): void {
    this.drops.next(files);
  }

}

interface FileProgress {
  name: string;
  progress: number;
  error?: Error;
}
