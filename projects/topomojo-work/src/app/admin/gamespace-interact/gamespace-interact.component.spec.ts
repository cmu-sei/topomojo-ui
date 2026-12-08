// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of, Subject } from 'rxjs';
import { DispatchService } from '../../api/dispatch.service';
import { Dispatch, DispatchSearch, NewDispatch } from '../../api/gen/models';
import { HubEvent, NotificationService } from '../../notification.service';
import { ApiStub } from '../../test-utils/api-stub';
import { fakeElementScroll } from '../../test-utils/element-scroll';
import { renderComponent } from '../../test-utils/render-component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { GamespaceInteractComponent } from './gamespace-interact.component';

// The API sends dates as ISO strings, which the template prints as they are.
function dispatch(overrides: Partial<Record<keyof Dispatch, unknown>> & { id: string }): Dispatch {
  return {
    trigger: 'whoami',
    targetGroup: 'gs-1',
    targetName: 'kali',
    result: '',
    error: '',
    whenCreated: '2026-05-01T10:00:00Z',
    whenUpdated: '2026-05-01T10:00:00Z',
    ...overrides,
  } as Dispatch;
}

const actor = { id: 'admin-1', name: 'Admin', color: 'info' };

describe('GamespaceInteractComponent', () => {
  // The log scrolls after rxjs timer(50), which schedules with setInterval.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderInteract(list: Dispatch[] = [
    dispatch({ id: 'd1', trigger: 'ls -la', targetName: 'kali', result: 'total 0', error: '' }),
    dispatch({ id: 'd2', trigger: 'ipconfig', targetName: 'win10', result: '', error: 'agent offline' }),
  ]) {
    const scroll = fakeElementScroll();
    const searches: DispatchSearch[] = [];
    const dispatchApi = {
      list: vi.fn((search: DispatchSearch) => {
        searches.push(search);
        return of(list.map((d) => ({ ...d })));
      }),
      create: vi.fn((_d: NewDispatch) => of({})),
      delete: vi.fn((_id: string) => of({})),
    } satisfies ApiStub<DispatchService>;
    const hub = {
      joinChannel: vi.fn((_id: string) => Promise.resolve()),
      dispatchEvents: new Subject<HubEvent>(),
    } satisfies Pick<NotificationService, 'joinChannel' | 'dispatchEvents'>;
    const result = await renderComponent(GamespaceInteractComponent, {
      declarations: [ConfirmButtonComponent],
      imports: [FontAwesomeModule],
      componentInputs: { id: 'gs-1' },
      providers: [
        { provide: DispatchService, useValue: dispatchApi },
        { provide: NotificationService, useValue: hub as Pick<NotificationService, 'joinChannel' | 'dispatchEvents'> as NotificationService },
      ],
    });
    result.fixture.detectChanges();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    return { ...result, dispatchApi, hub, searches, scroll, user };
  }

  function entries(container: Element): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>('.display > div'));
  }

  function triggers(container: Element): string[] {
    return entries(container).map((e) => e.querySelector('span.m-1')?.textContent?.trim() ?? '');
  }

  /**
   * Verifies: the dispatcher joins the gamespace's hub channel and lists its dispatches with time, target,
   * command, result and error.
   * Interacts with: NotificationService.joinChannel, DispatchService.list.
   * Data: gamespace gs-1 with two dispatches, one with a result and one with an error.
   */
  it('joins the gamespace channel and lists its dispatches', async () => {
    const { hub, searches, container } = await renderInteract();

    expect(hub.joinChannel).toHaveBeenCalledWith('gs-1');
    expect(searches[0]).toEqual({ gs: 'gs-1' });
    expect(triggers(container)).toEqual(['ls -la', 'ipconfig']);
    const [first, second] = entries(container);
    expect(within(first).getByText('kali')).toBeInTheDocument();
    expect(within(first).getAllByText('2026-05-01T10:00:00Z')).toHaveLength(1);
    expect(within(first).getByText('total 0')).toBeInTheDocument();
    expect(within(second).getByText('agent offline')).toHaveClass('text-danger');
  });

  /**
   * Verifies: the first render joins the channel and loads the list twice, once from the id input and once
   * after the view is built (current behavior).
   * Interacts with: NotificationService.joinChannel, DispatchService.list.
   * Data: id input gs-1.
   */
  it('joins and loads twice on the first render (current behavior)', async () => {
    const { hub, dispatchApi } = await renderInteract();

    // Current behavior; see the defects list.
    expect(hub.joinChannel.mock.calls).toEqual([['gs-1'], ['gs-1']]);
    expect(dispatchApi.list).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: after loading, the log scrolls to its bottom without animation.
   * Interacts with: Element.scroll (fakeElementScroll), the 50 ms timer.
   * Data: two dispatches.
   */
  it('scrolls the log to the bottom after loading', async () => {
    const { scroll, container } = await renderInteract();
    expect(scroll).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(50);

    const log = container.querySelector('.display');
    expect(scroll.mock.contexts.every((el) => el === log)).toBe(true);
    expect(scroll).toHaveBeenLastCalledWith({ top: log?.scrollHeight, left: 0, behavior: 'auto' });
  });

  /**
   * Verifies: Enter sends the typed command to the bracketed target in this gamespace and clears the box.
   * Interacts with: the command box, DispatchService.create.
   * Data: "[kali] cat /etc/hosts".
   */
  it('sends a command to a named target', async () => {
    const { dispatchApi, user } = await renderInteract();
    const box = screen.getByPlaceholderText('[target] command');

    // '[[' types a literal '[' (user-event reads '[Key]' as a key name).
    await user.type(box, '[[kali] cat /etc/hosts{Enter}');

    expect(dispatchApi.create).toHaveBeenCalledWith({ targetGroup: 'gs-1', targetName: 'kali', trigger: 'cat /etc/hosts' });
    expect(box).toHaveValue('');
  });

  /**
   * Verifies: a command without a bracketed target goes to every agent (no target name), with extra spaces dropped.
   * Interacts with: the command box, DispatchService.create.
   * Data: "  uname   -a ".
   */
  it('sends a command without a target to every agent', async () => {
    const { dispatchApi, user } = await renderInteract();

    await user.type(screen.getByPlaceholderText('[target] command'), '  uname   -a {Enter}');

    expect(dispatchApi.create).toHaveBeenCalledWith({ targetGroup: 'gs-1', targetName: undefined, trigger: 'uname -a' });
  });

  /**
   * Verifies: Enter on a blank command sends nothing.
   * Interacts with: the command box, DispatchService.create.
   * Data: three spaces.
   */
  it('sends nothing for a blank command', async () => {
    const { dispatchApi, user } = await renderInteract();

    await user.type(screen.getByPlaceholderText('[target] command'), '   {Enter}');

    expect(dispatchApi.create).not.toHaveBeenCalled();
  });

  /**
   * Verifies: the delete and repeat buttons carry only an icon, so they have no accessible name (current behavior).
   * Interacts with: the dispatch entry buttons.
   * Data: the first dispatch.
   */
  it('renders the delete and repeat buttons with no accessible name (current behavior)', async () => {
    const { container } = await renderInteract();

    const [del, repeat] = within(entries(container)[0]).getAllByRole('button');
    // Current behavior; see the defects list.
    expect(del).toHaveAccessibleName('');
    expect(repeat).toHaveAccessibleName('');
  });

  /**
   * Verifies: confirming an entry's delete button deletes that dispatch.
   * Interacts with: real ConfirmButtonComponent, DispatchService.delete.
   * Data: the second dispatch (d2).
   */
  it('deletes a dispatch once confirmed', async () => {
    const { dispatchApi, user, container } = await renderInteract();
    const entry = entries(container)[1];

    await user.click(within(entry).getAllByRole('button')[0]);
    await user.click(within(entry).getByRole('button', { name: 'Confirm' }));

    expect(dispatchApi.delete).toHaveBeenCalledWith('d2');
  });

  /**
   * Verifies: confirming an entry's repeat button sends the same dispatch again.
   * Interacts with: real ConfirmButtonComponent, DispatchService.create.
   * Data: the first dispatch (d1).
   */
  it('repeats a dispatch once confirmed', async () => {
    const { dispatchApi, user, container } = await renderInteract();
    const entry = entries(container)[0];
    const repeat = within(entry).getAllByRole('button')[1];

    await user.click(repeat);
    await user.click(within(repeat.parentElement as HTMLElement).getByRole('button', { name: 'Confirm' }));

    expect(dispatchApi.create).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1', trigger: 'ls -la', targetName: 'kali' }));
  });

  /**
   * Verifies: a hub DISPATCH.DELETE event removes that entry.
   * Interacts with: NotificationService.dispatchEvents.
   * Data: the API's delete payload, { id, targetGroup }, for d1.
   */
  it('removes an entry the hub reports deleted', async () => {
    const { fixture, hub, container } = await renderInteract();

    hub.dispatchEvents.next({ action: 'DISPATCH.DELETE', actor, model: { id: 'd1', targetGroup: 'gs-1' } });
    fixture.detectChanges();

    expect(triggers(container)).toEqual(['ipconfig']);
  });

  /**
   * Verifies: a hub update newer than the entry replaces its result and error, and an older one is ignored.
   * Interacts with: NotificationService.dispatchEvents.
   * Data: d2 updated at 10:05 with a result, then a stale 09:00 update.
   */
  it('applies newer hub updates to an entry and ignores older ones', async () => {
    const { fixture, hub, container } = await renderInteract();
    const update = (whenUpdated: string, result: string) => hub.dispatchEvents.next({
      action: 'DISPATCH.UPDATE',
      actor,
      model: dispatch({ id: 'd2', trigger: 'ipconfig', targetName: 'win10', result, error: '', whenUpdated }),
    });

    update('2026-05-01T10:05:00Z', 'Windows IP Configuration');
    fixture.detectChanges();
    const entry = entries(container)[1];
    expect(within(entry).getByText('Windows IP Configuration')).toBeInTheDocument();
    expect(within(entry).queryByText('agent offline')).not.toBeInTheDocument();

    update('2026-05-01T09:00:00Z', 'stale');
    fixture.detectChanges();
    expect(within(entry).queryByText('stale')).not.toBeInTheDocument();
    expect(within(entry).getByText('Windows IP Configuration')).toBeInTheDocument();
  });

  /**
   * Verifies: a hub event for a new dispatch appends it and scrolls the log smoothly.
   * Interacts with: NotificationService.dispatchEvents, Element.scroll (fakeElementScroll).
   * Data: a DISPATCH.CREATE for d3.
   */
  it('appends a new dispatch from the hub and scrolls smoothly', async () => {
    const { fixture, hub, scroll, container } = await renderInteract();
    await vi.advanceTimersByTimeAsync(50);
    scroll.mockClear();

    hub.dispatchEvents.next({ action: 'DISPATCH.CREATE', actor, model: dispatch({ id: 'd3', trigger: 'hostname' }) });
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(50);

    expect(triggers(container)).toEqual(['ls -la', 'ipconfig', 'hostname']);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
  });

  /**
   * Verifies: a new id input clears the log, joins the new gamespace's channel and loads its dispatches.
   * Interacts with: fixture.componentRef.setInput, NotificationService.joinChannel, DispatchService.list.
   * Data: id gs-1, then gs-2.
   */
  it('reloads for a new gamespace id', async () => {
    const { fixture, hub, searches } = await renderInteract();

    fixture.componentRef.setInput('id', 'gs-2');
    fixture.detectChanges();

    expect(hub.joinChannel).toHaveBeenLastCalledWith('gs-2');
    expect(searches[searches.length - 1]).toEqual({ gs: 'gs-2' });
  });

  /**
   * Verifies: once the dispatcher is destroyed it stops listening to hub events.
   * Interacts with: NotificationService.dispatchEvents.
   * Data: the fixture destroyed after render.
   */
  it('stops listening to the hub when destroyed', async () => {
    const { fixture, hub } = await renderInteract();
    expect(hub.dispatchEvents.observed).toBe(true);

    fixture.destroy();

    expect(hub.dispatchEvents.observed).toBe(false);
  });
});
