// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { of } from 'rxjs';
import { ApiKey } from '../../api/gen/models';
import { ProfileService } from '../../api/profile.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { ClipspanComponent } from '../../utility/clipspan/clipspan.component';
import { ConfirmButtonComponent } from '../../utility/confirm-button/confirm-button.component';
import { ApikeysComponent } from './apikeys.component';

const keys: ApiKey[] = [
  { id: 'key-1', name: 'automation', whenCreated: '2026-03-04T05:06:07.123Z' },
  { id: 'key-2', name: 'grader', whenCreated: '2026-04-05T06:07:08.456Z' },
];

describe('ApikeysComponent', () => {
  // The list is loaded through debounceTime(300), which rxjs schedules with
  // setInterval and measures with Date.now.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderApikeys(list: ApiKey[] = keys) {
    const profileApi = {
      getApiKeys: vi.fn(() => of(list)),
      generateApiKey: vi.fn(() => of({ value: 'new-secret-value' })),
      deleteApiKey: vi.fn(() => of(null)),
    } satisfies ApiStub<ProfileService>;
    const result = await renderComponent(ApikeysComponent, {
      declarations: [ConfirmButtonComponent, ClipspanComponent],
      imports: [FontAwesomeModule],
      componentInputs: { id: 'user-7' },
      providers: [{ provide: ProfileService, useValue: profileApi }],
    });
    await settle(result.fixture);
    return { ...result, profileApi };
  }

  async function settle(fixture: { detectChanges: () => void }) {
    await vi.advanceTimersByTimeAsync(300);
    fixture.detectChanges();
  }

  /**
   * Verifies: the user's keys are listed with their creation time (to the second) and name.
   * Interacts with: ProfileService.getApiKeys.
   * Data: id input user-7; two keys.
   */
  it('lists the user keys with their creation time and name', async () => {
    const { profileApi } = await renderApikeys();

    expect(profileApi.getApiKeys).toHaveBeenCalledWith('user-7');
    expect(screen.getByText('2026-03-04T05:06:07')).toBeInTheDocument();
    expect(screen.getByText(/by automation/)).toBeInTheDocument();
    expect(screen.getByText('2026-04-05T06:07:08')).toBeInTheDocument();
    expect(screen.getByText(/by grader/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
  });

  /**
   * Verifies: Generate asks the API for a key for this user, shows the new value and reloads the list.
   * Interacts with: ProfileService.generateApiKey, ProfileService.getApiKeys, real ClipspanComponent.
   * Data: id input user-7; generateApiKey returns new-secret-value.
   */
  it('generates a key, shows its value and reloads the list', async () => {
    const { fixture, profileApi } = await renderApikeys();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    expect(screen.queryByText('new-secret-value')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Generate' }));
    await settle(fixture);

    expect(profileApi.generateApiKey).toHaveBeenCalledWith('user-7');
    expect(screen.getByText('new-secret-value')).toBeInTheDocument();
    expect(profileApi.getApiKeys).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: confirming Delete removes that key through the API and reloads the list.
   * Interacts with: real ConfirmButtonComponent, ProfileService.deleteApiKey, ProfileService.getApiKeys.
   * Data: two keys; the second key's Delete is confirmed.
   */
  it('deletes a key once confirmed and reloads the list', async () => {
    const { fixture, profileApi } = await renderApikeys();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    expect(profileApi.deleteApiKey).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await settle(fixture);

    expect(profileApi.deleteApiKey).toHaveBeenCalledWith('key-2');
    expect(profileApi.getApiKeys).toHaveBeenCalledTimes(2);
  });

  /**
   * Verifies: cancelling the Delete confirmation deletes nothing.
   * Interacts with: real ConfirmButtonComponent, ProfileService.deleteApiKey.
   * Data: two keys; the first key's Delete is cancelled.
   */
  it('keeps the key when the delete is cancelled', async () => {
    const { profileApi } = await renderApikeys();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(profileApi.deleteApiKey).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);
  });

  /**
   * Verifies: a user with no keys sees only the Generate button.
   * Interacts with: ProfileService.getApiKeys.
   * Data: an empty key list.
   */
  it('shows only Generate when the user has no keys', async () => {
    await renderApikeys([]);

    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate' })).toBeInTheDocument();
  });
});
