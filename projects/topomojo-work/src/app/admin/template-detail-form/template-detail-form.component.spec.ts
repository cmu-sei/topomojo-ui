// Copyright 2021 Carnegie Mellon University.
// Released under a 3 Clause BSD-style license. See LICENSE.md in the project root.

import { describe, it, expect, vi } from 'vitest';
import { Component, Input } from '@angular/core';
import { By } from '@angular/platform-browser';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { ButtonsModule } from 'ngx-bootstrap/buttons';
import { TooltipModule } from 'ngx-bootstrap/tooltip';
import { of } from 'rxjs';
import { AdminFeatures, AdminService } from '../../api/admin.service';
import { ChangedTemplateDetail, TemplateDetail } from '../../api/gen/models';
import { TemplateService } from '../../api/template.service';
import { ApiStub } from '../../test-utils/api-stub';
import { renderComponent } from '../../test-utils/render-component';
import { JsonParsePipe } from '../../utility/json-parse.pipe';
import { TemplateDetailFormComponent } from './template-detail-form.component';

@Component({ selector: 'app-error-div', template: '', standalone: false })
class ErrorDivStub {
  @Input() errors: unknown[] = [];
}

const detailJson = JSON.stringify({ Name: 'win11', Firmware: 'efi', Disks: [{ Path: '[ds] win11.vmdk' }] });

function template(overrides: Partial<TemplateDetail> = {}): TemplateDetail {
  return {
    id: 't-1',
    name: 'win11',
    description: 'Windows 11 desktop',
    audience: 'red',
    networks: 'lan wan',
    guestinfo: 'keyboard=us',
    detail: detailJson,
    isPublished: false,
    isLinked: false,
    ...overrides,
  };
}

describe('TemplateDetailFormComponent', () => {
  interface Options {
    template?: TemplateDetail;
    linked?: boolean;
    features?: AdminFeatures;
  }

  async function renderForm(options: Options = {}) {
    const templateApi = {
      updateDetail: vi.fn((_t: ChangedTemplateDetail) => of(null)),
    } satisfies ApiStub<TemplateService>;
    const adminApi = {
      getFeatures: vi.fn(() => of(options.features ?? { templateSources: false })),
    } satisfies ApiStub<AdminService>;
    const t = options.template ?? template();
    const result = await renderComponent(TemplateDetailFormComponent, {
      declarations: [ErrorDivStub, JsonParsePipe],
      imports: [FontAwesomeModule, ButtonsModule, TooltipModule],
      componentInputs: { template: t, linked: options.linked ?? false },
      providers: [
        { provide: TemplateService, useValue: templateApi },
        { provide: AdminService, useValue: adminApi },
      ],
    });
    // ngModel writes values and disabled states in a microtask.
    await result.fixture.whenStable();
    result.fixture.detectChanges();
    return { ...result, templateApi, template: t, user: userEvent.setup() };
  }

  const saveButtons = () => screen.getAllByRole('button', { name: 'Save Settings' });
  const firmware = () => screen.getByLabelText('Firmware') as HTMLSelectElement;
  const nested = () => screen.getByLabelText('Nested Virtualization') as HTMLInputElement;
  const detail = () => screen.getByLabelText('Detail') as HTMLTextAreaElement;

  /**
   * Verifies: the form shows the template's settings with their length counters, and both Save buttons
   * start disabled.
   * Interacts with: the template input.
   * Data: an unlinked template with every text field set.
   */
  it('shows the template settings with Save disabled', async () => {
    await renderForm();

    expect(screen.getByLabelText('Name')).toHaveValue('win11');
    expect(screen.getByLabelText('Description')).toHaveValue('Windows 11 desktop');
    expect(screen.getByLabelText('Audience')).toHaveValue('red');
    expect(screen.getByLabelText('Networks')).toHaveValue('lan wan');
    expect(screen.getByLabelText('Guest Settings')).toHaveValue('keyboard=us');
    expect(detail()).toHaveValue(detailJson);
    expect(screen.getByText('5 / 64')).toBeInTheDocument();
    expect(screen.getByText('18 / 255')).toBeInTheDocument();
    expect(screen.getByText('11 / 1024')).toBeInTheDocument();
    expect(saveButtons()).toHaveLength(2);
    saveButtons().forEach((b) => expect(b).toBeDisabled());
  });

  /**
   * Verifies: editing a field enables Save, and saving sends the edited template and disables Save again.
   * Interacts with: the Name field, the Save button, TemplateService.updateDetail.
   * Data: the name changed to win11-pro.
   */
  it('saves the edited template and returns to pristine', async () => {
    const { fixture, templateApi, user } = await renderForm();

    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'win11-pro');
    saveButtons().forEach((b) => expect(b).toBeEnabled());

    await user.click(saveButtons()[0]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(templateApi.updateDetail).toHaveBeenCalledWith(expect.objectContaining({ id: 't-1', name: 'win11-pro', detail: detailJson }));
    saveButtons().forEach((b) => expect(b).toBeDisabled());
  });

  /**
   * Verifies: an unlinked template can be published from the form: the toggle shows Hidden, a click
   * makes it Published, and Save sends isPublished.
   * Interacts with: the linked input, the ngx-bootstrap btnCheckbox toggle, TemplateService.updateDetail.
   * Data: linked false; isPublished false.
   */
  it('lets an unlinked template be published', async () => {
    const { templateApi, user } = await renderForm({ linked: false });

    const toggle = screen.getByLabelText('Hidden (not shown in Add Templates).');
    await user.click(toggle);

    expect(toggle).toHaveAccessibleName('Published (visible in Add Templates).');
    await user.click(saveButtons()[0]);
    expect(templateApi.updateDetail).toHaveBeenCalledWith(expect.objectContaining({ id: 't-1', isPublished: true }));
  });

  /**
   * Verifies: a linked template has no Published toggle.
   * Interacts with: the linked input.
   * Data: linked true.
   */
  it('hides the Published toggle for a linked template', async () => {
    await renderForm({ linked: true });

    expect(screen.queryByLabelText('Hidden (not shown in Add Templates).')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Published (visible in Add Templates).')).not.toBeInTheDocument();
    expect(screen.queryByText('Published templates show up in every workspace’s “Add Templates”.')).not.toBeInTheDocument();
  });

  /**
   * Verifies: an unlinked template shows Firmware, Nested Virtualization and Detail, and no Parent Detail.
   * Interacts with: template.isLinked.
   * Data: isLinked false.
   */
  it('shows the hardware settings and Detail for an unlinked template', async () => {
    await renderForm();

    expect(firmware()).toBeInTheDocument();
    expect(nested()).toBeInTheDocument();
    expect(detail()).toBeInTheDocument();
    expect(screen.queryByText('Parent Detail')).not.toBeInTheDocument();
  });

  /**
   * Verifies: a linked template shows its parent's Detail, pretty-printed, instead of the hardware settings
   * and its own Detail.
   * Interacts with: template.isLinked, template.parent.detail, real JsonParsePipe.
   * Data: isLinked true with a parent whose Detail is {"Name":"base"}.
   */
  it('shows the parent Detail for a linked template', async () => {
    const { container } = await renderForm({
      template: template({ isLinked: true, detail: '', parent: { id: 't-base', detail: '{"Name":"base"}' } }),
    });

    expect(screen.getByText('Parent Detail')).toBeInTheDocument();
    expect(container.querySelector('pre')?.textContent).toBe(JSON.stringify({ Name: 'base' }, null, 2));
    expect(screen.queryByLabelText('Firmware')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nested Virtualization')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Detail')).not.toBeInTheDocument();
  });

  /**
   * Verifies: the hardware controls show what the Detail sets: EFI firmware and nested virtualization off.
   * Interacts with: readHardware through the form.
   * Data: Detail with Firmware efi and no NestedVirtualization.
   */
  it('reads the firmware and nested virtualization from the Detail', async () => {
    await renderForm();

    expect(firmware()).toBeEnabled();
    expect(firmware()).toHaveValue('efi');
    expect(nested()).toBeEnabled();
    expect(nested()).not.toBeChecked();
  });

  /**
   * Verifies: a "vhv.enable=true" line in Guest Settings shows nested virtualization as on.
   * Interacts with: readHardware with the Guest Settings text.
   * Data: Detail without NestedVirtualization; guestinfo "vhv.enable=true".
   */
  it('shows nested virtualization from a Guest Settings line', async () => {
    await renderForm({ template: template({ guestinfo: 'vhv.enable=true' }) });

    expect(nested()).toBeChecked();
  });

  /**
   * Verifies: choosing BIOS writes Firmware into the Detail JSON, keeping the other settings, and enables Save.
   * Interacts with: the Firmware select, writeHardware through the form.
   * Data: Detail with Firmware efi.
   */
  it('writes the chosen firmware into the Detail', async () => {
    const { fixture, user } = await renderForm();

    await user.selectOptions(firmware(), 'BIOS');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(JSON.parse(detail().value)).toEqual({ Name: 'win11', Firmware: 'bios', Disks: [{ Path: '[ds] win11.vmdk' }] });
    expect(firmware()).toHaveValue('bios');
    saveButtons().forEach((b) => expect(b).toBeEnabled());
  });

  /**
   * Verifies: checking Nested Virtualization writes it into the Detail JSON.
   * Interacts with: the Nested Virtualization checkbox, writeHardware through the form.
   * Data: Detail without NestedVirtualization.
   */
  it('writes nested virtualization into the Detail', async () => {
    const { fixture, user } = await renderForm();

    await user.click(nested());
    await fixture.whenStable();
    fixture.detectChanges();

    expect(JSON.parse(detail().value).NestedVirtualization).toBe(true);
    expect(nested()).toBeChecked();
  });

  /**
   * Verifies: a template with no Detail of its own disables both hardware controls and says why.
   * Interacts with: the hasDetail check.
   * Data: detail empty.
   */
  it('disables the hardware controls when the template has no Detail', async () => {
    await renderForm({ template: template({ detail: '' }) });

    expect(firmware()).toBeDisabled();
    expect(nested()).toBeDisabled();
    expect(screen.getAllByText(/Disabled because this template has no Detail of its own\./)).toHaveLength(2);
  });

  /**
   * Verifies: typing invalid JSON in Detail disables both hardware controls.
   * Interacts with: the Detail textarea, readHardware through the form.
   * Data: Detail replaced with "{ not json".
   */
  it('disables the hardware controls while the Detail is not valid JSON', async () => {
    const { fixture, user } = await renderForm();

    await user.clear(detail());
    detail().focus();
    await user.paste('{ not json');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(firmware()).toBeDisabled();
    expect(nested()).toBeDisabled();
    expect(screen.queryByText(/Disabled because this template has no Detail/)).not.toBeInTheDocument();
  });

  /**
   * Verifies: saving with invalid JSON in Detail sends nothing and hands the parse error to the error list.
   * Interacts with: the Save button, TemplateService.updateDetail, ErrorDivStub's errors input.
   * Data: Detail replaced with "{ not json".
   */
  it('reports invalid Detail JSON instead of saving', async () => {
    const { fixture, templateApi, user } = await renderForm();

    await user.clear(detail());
    detail().focus();
    await user.paste('{ not json');
    await user.click(saveButtons()[1]);

    expect(templateApi.updateDetail).not.toHaveBeenCalled();
    const errors = fixture.debugElement.query(By.directive(ErrorDivStub)).componentInstance as ErrorDivStub;
    expect(errors.errors).toHaveLength(1);
    expect(errors.errors[0]).toBeInstanceOf(SyntaxError);
  });

  /**
   * Verifies: with template sources on, the Detail help links to the Disks tab in a new window.
   * Interacts with: AdminService.getFeatures, the real router link.
   * Data: templateSources true.
   */
  it('links to the Disks tab when template sources are on', async () => {
    await renderForm({ features: { templateSources: true } });

    const link = screen.getByRole('link', { name: 'Disks' });
    expect(link).toHaveAttribute('href', '/admin/disks');
    expect(link).toHaveAttribute('target', '_blank');
  });

  /**
   * Verifies: with template sources off there is no Disks link.
   * Interacts with: AdminService.getFeatures.
   * Data: templateSources false.
   */
  it('has no Disks link when template sources are off', async () => {
    await renderForm({ features: { templateSources: false } });

    expect(screen.queryByRole('link', { name: 'Disks' })).not.toBeInTheDocument();
  });
});
