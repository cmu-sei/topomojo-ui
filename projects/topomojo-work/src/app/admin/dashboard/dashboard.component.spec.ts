// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';

import { AdminService } from '../../api/admin.service';
import { CapacityView, DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ DashboardComponent ],
      providers: [
        { provide: AdminService, useValue: { getCapacity: () => of({ nodes: [], storage: [] }), listConnections: () => of([]) } }
      ],
      schemas: [ NO_ERRORS_SCHEMA ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('DashboardComponent hypervisor capacity', () => {
  const create = (getCapacity: () => any): DashboardComponent =>
    new DashboardComponent({ getCapacity, listConnections: () => of([]) } as unknown as AdminService);

  it('emits nothing until the first read returns, so the template shows Loading', fakeAsync(() => {
    const values: CapacityView[] = [];
    const sub = create(() => of({ nodes: [] }).pipe(delay(1000))).capacity.subscribe(v => values.push(v));
    tick(500);
    expect(values).toEqual([]);
    tick(1000);
    expect(values.length).toBe(1);
    expect('data' in values[0]).toBeTrue();
    sub.unsubscribe();
  }));

  it('reports and logs the HTTP status when the read fails', fakeAsync(() => {
    spyOn(console, 'error');
    const values: CapacityView[] = [];
    const sub = create(() => throwError(() => new HttpErrorResponse({ status: 500 })))
      .capacity.subscribe(v => values.push(v));
    tick(500);
    expect(values).toEqual([{ error: 'The API returned HTTP 500.' }]);
    expect(console.error).toHaveBeenCalled();
    sub.unsubscribe();
  }));

  it('tells authorization and network failures apart', () => {
    const c = create(() => of(null));
    expect(c.describeError(new HttpErrorResponse({ status: 403 }))).toBe('Not authorized (HTTP 403).');
    expect(c.describeError(new HttpErrorResponse({ status: 0 }))).toBe('The API could not be reached.');
  });

  it('clamps bar values to 0-100', () => {
    const c = create(() => of(null));
    expect(c.clamp(130)).toBe(100);
    expect(c.clamp(-5)).toBe(0);
    expect(c.clamp(42)).toBe(42);
  });

  it('uses a neutral bar for unavailable hosts', () => {
    const c = create(() => of(null));
    expect(c.level(95, false)).toBe('bg-secondary');
    expect(c.level(95)).toBe('bg-danger');
  });

  it('switches to TB at 1024 GB', () => {
    const c = create(() => of(null));
    expect(c.size(20480 * 1024)).toBe('20.0 TB');
    expect(c.size(512 * 1024)).toBe('512 GB');
    expect(c.size(8 * 1024)).toBe('8.0 GB');
  });
});
