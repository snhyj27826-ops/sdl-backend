import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type UserDocument = User & Document;

// Authenticator-app (TOTP) sign-in. The secrets are never loaded unless a
// query asks for them with select('+twoFactor.secret').
@Schema({ _id: false })
export class TwoFactor {
  @Prop({ default: false })
  enabled: boolean;

  @Prop({ select: false })
  secret?: string;

  // Generated during setup; becomes `secret` once the first code is right.
  @Prop({ select: false })
  pendingSecret?: string;

  // Time step of the last accepted code, so a code cannot be used twice.
  @Prop()
  lastUsedStep?: number;

  @Prop({ default: 0 })
  failedAttempts: number;

  @Prop()
  lockedUntil?: Date;

  @Prop()
  enabledAt?: Date;
}

export const TwoFactorSchema = SchemaFactory.createForClass(TwoFactor);

// A one-time link for a new staff member (or a password reset) to choose
// their own password. Only the SHA-256 of the token is stored.
@Schema({ _id: false })
export class Invite {
  @Prop({ required: true, select: false })
  tokenHash: string;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop({ required: true })
  sentAt: Date;
}

export const InviteSchema = SchemaFactory.createForClass(Invite);

@Schema()
export class User {
  @Prop({
    unique: true,
    required: true,
  })
  email: string;

  @Prop({ required: true })
  password: string;

  @Prop({})
  firstName: string;

  @Prop({})
  lastName: string;

  @Prop({})
  nationality: string;

  @Prop({})
  name: string;

  @Prop({ default: 'user' })
  role: string;

  // Areas of sdl-admin a staff account may use (see Permission).
  @Prop({ type: [String], default: undefined })
  permissions?: string[];

  // Profile of a staff account, edited by themselves in sdl-admin.
  @Prop()
  phoneNumber?: string;

  // Position in the party, e.g. "Претседател на ОО Куманово".
  @Prop()
  partyRole?: string;

  // Whose members and volunteers the account may see; set by owners in
  // sdl-admin, never by the person (see auth/municipality-scope.ts).
  // `allMunicipalities` is for e.g. the party president; otherwise only the
  // assigned municipality codes. Neither set means nobody.
  @Prop()
  allMunicipalities?: boolean;

  @Prop({ type: [String], default: undefined })
  assignedMunicipalities?: string[];

  @Prop({ type: TwoFactorSchema, default: () => ({}) })
  twoFactor: TwoFactor;

  // Set when an owner turns the staff account off in sdl-admin. It cannot
  // sign in, and its open sessions stop at the next request.
  @Prop()
  disabledAt?: Date;

  // Raised to end every open session of the account (see auth/sessions.ts).
  @Prop()
  sessionVersion?: number;

  // Open invitation; removed once the password is chosen.
  @Prop({ type: InviteSchema })
  invite?: Invite;

  // Last completed sign-in to sdl-admin (password and 2FA code).
  @Prop()
  lastSignInAt?: Date;

  @Prop({ default: Date.now() })
  createdAt: Date;

  @Prop({ default: Date.now() })
  updatedAt: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
