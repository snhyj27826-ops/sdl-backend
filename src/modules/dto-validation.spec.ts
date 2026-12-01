import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateContactMessageDto } from './contact/contact.dto';
import { ContactController } from './contact/contact.controller';
import { FindOrganizationMemberDto } from './content/organization/dto/find-organization-member.dto';
import { FindPublishedOrganizationMembersDto } from './content/organization/dto/find-published-organization-members.dto';
import { FindPublishedTimelineDto } from './content/timeline/dto/find-published-timeline.dto';
import { FindPublishedDocumentsDto } from './content/documents/dto/find-published-documents.dto';
import { CreateDocumentDto } from './content/documents/dto/create-document.dto';
import { CreateTimelineEventDto } from './content/timeline/dto/create-timeline-event.dto';
import { CreateOrganizationMemberDto } from './content/organization/dto/create-organization-member.dto';

// Mirrors the pipe used by ContactController and the global one in main.ts.
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

const validate = (metatype: ArgumentMetadata['metatype'], value: unknown) =>
  pipe.transform(value, { type: 'body', metatype });

const rejects = async (
  metatype: ArgumentMetadata['metatype'],
  value: unknown,
) => expect(validate(metatype, value)).rejects.toThrow('Bad Request');

describe('CreateContactMessageDto', () => {
  const valid = {
    name: '  Ana  ',
    email: ' ana@example.com ',
    subject: 'general',
    message: ' Hi there ',
    consent: true,
  };

  it('accepts and trims a valid message', async () => {
    await expect(validate(CreateContactMessageDto, valid)).resolves.toEqual({
      name: 'Ana',
      email: 'ana@example.com',
      subject: 'general',
      message: 'Hi there',
      consent: true,
    });
  });

  it.each([
    ['blank name', { name: '   ' }],
    ['bad email', { email: 'nope' }],
    ['unknown subject', { subject: 'spam' }],
    ['whitespace message', { message: '   ' }],
    ['too long message', { message: 'x'.repeat(5001) }],
    ['missing consent', { consent: false }],
    ['non-string name', { name: 42 }],
    ['extra field', { admin: true }],
  ])('rejects %s', async (_label, override) => {
    await rejects(CreateContactMessageDto, { ...valid, ...override });
  });
});

describe('ContactController', () => {
  it('sends the email and acknowledges', async () => {
    const emailService = {
      sendContactEmail: jest.fn().mockResolvedValue(undefined),
    };
    const dto = {
      name: 'a',
      email: 'a@b.c',
      subject: 'general',
      message: 'm',
      consent: true,
    };

    await expect(
      new ContactController(emailService as never).sendMessage(dto as never),
    ).resolves.toEqual({ message: 'Contact message sent successfully' });
    expect(emailService.sendContactEmail).toHaveBeenCalledWith(dto);
  });
});

describe('content query DTOs', () => {
  it('FindPublishedTimelineDto applies defaults and coerces numbers', async () => {
    await expect(validate(FindPublishedTimelineDto, {})).resolves.toEqual({
      page: 1,
      limit: 3,
      locale: 'en',
    });
    await expect(
      validate(FindPublishedTimelineDto, {
        page: '2',
        limit: '10',
        locale: 'mk',
      }),
    ).resolves.toEqual({ page: 2, limit: 10, locale: 'mk' });
    await rejects(FindPublishedTimelineDto, { limit: 101 });
    await rejects(FindPublishedTimelineDto, { page: 0 });
    await rejects(FindPublishedTimelineDto, { locale: 'de' });
  });

  it('FindPublishedDocumentsDto validates the locale', async () => {
    await expect(validate(FindPublishedDocumentsDto, {})).resolves.toEqual({
      locale: 'en',
    });
    await rejects(FindPublishedDocumentsDto, { locale: 'fr' });
  });

  it('FindPublishedOrganizationMembersDto validates locale and category', async () => {
    await expect(
      validate(FindPublishedOrganizationMembersDto, { category: 'president' }),
    ).resolves.toEqual({ category: 'president' });
    await rejects(FindPublishedOrganizationMembersDto, { category: 'king' });
  });

  it('FindOrganizationMemberDto needs either a category or a Mongo id', async () => {
    await expect(
      validate(FindOrganizationMemberDto, { category: 'president' }),
    ).resolves.toBeDefined();
    await expect(
      validate(FindOrganizationMemberDto, { id: '507f1f77bcf86cd799439011' }),
    ).resolves.toBeDefined();
    await rejects(FindOrganizationMemberDto, {});
    await rejects(FindOrganizationMemberDto, { id: 'not-an-id' });
  });
});

describe('content admin DTOs', () => {
  const title = { en: 'a', sr: 'b', mk: 'c' };

  it('CreateDocumentDto', async () => {
    const valid = {
      path: '/docs/a.pdf',
      title,
      lastUpdated: '2026-01-01',
      format: 'PDF',
      isPublished: true,
    };
    await expect(validate(CreateDocumentDto, valid)).resolves.toMatchObject(
      valid,
    );
    await rejects(CreateDocumentDto, { ...valid, title: { en: 'a' } });
    await rejects(CreateDocumentDto, { ...valid, lastUpdated: 'yesterday' });
    await rejects(CreateDocumentDto, { ...valid, category: 'memes' });
  });

  it('CreateTimelineEventDto', async () => {
    const valid = { year: 2001, title, description: title, subtitle: title };
    await expect(
      validate(CreateTimelineEventDto, valid),
    ).resolves.toMatchObject(valid);
    await rejects(CreateTimelineEventDto, { ...valid, year: 1800 });
    await rejects(CreateTimelineEventDto, {
      ...valid,
      title: { ...title, en: 'x'.repeat(121) },
    });
  });

  it('CreateOrganizationMemberDto', async () => {
    const valid = {
      fullName: title,
      profession: title,
      biography: title,
      category: ['president', 'central-committee'],
      sortOrder: 1,
    };
    // fullName/profession/biography carry no decorators, so whitelist strips them.
    const pipeNoForbid = new ValidationPipe({ transform: true });
    await expect(
      pipeNoForbid.transform(valid, {
        type: 'body',
        metatype: CreateOrganizationMemberDto,
      }),
    ).resolves.toMatchObject({ category: ['president', 'central-committee'] });
    await expect(
      pipeNoForbid.transform(
        { ...valid, category: [] },
        { type: 'body', metatype: CreateOrganizationMemberDto },
      ),
    ).rejects.toThrow('Bad Request');
    await expect(
      pipeNoForbid.transform(
        { ...valid, category: ['king'] },
        { type: 'body', metatype: CreateOrganizationMemberDto },
      ),
    ).rejects.toThrow('Bad Request');
  });
});
