import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Role } from './roles.enum';
import { UserService } from '../user/user.service';
import { JwtService } from '@nestjs/jwt';
import { User } from '../user/user.schema';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
  ) {}

  async validateUser(email: string, password: string): Promise<User> {
    const user = await this.userService.findOne(email);
    // Same answer for an unknown email and a wrong password, so the login form
    // cannot be used to find out which addresses have accounts.
    if (!user || !(await bcrypt.compare(password ?? '', user.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    // A turned-off staff account gets the same answer as a wrong password.
    if (user.disabledAt) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validatedUser = user.toObject();
    delete validatedUser.password;
    return validatedUser;
  }

  // The staff account with this email, if there is one. Failed sign-ins are
  // logged only for staff, never for arbitrary addresses typed in.
  async findStaff(email: unknown) {
    if (typeof email !== 'string') {
      return null;
    }
    const user = await this.userService.findOne(email);
    return user?.role === Role.Staff ? user : null;
  }

  async login(user: any) {
    const payload = {
      username: user.email,
      sub: user._id,
      role: user.role,
    };

    return {
      accessToken: this.jwtService.sign(payload),
    };
  }

  async register(registerDto: any): Promise<{ accessToken: string }> {
    const existingUser = await this.userService.findOne(registerDto.email);
    if (existingUser) {
      throw new ConflictException('Email already exists');
    }
    // Only these fields come from the request. Anything else, the role in
    // particular, is ignored, so registering never grants admin access.
    const { email, password, firstName, lastName, nationality } = registerDto;
    const user = await this.userService.create({
      email,
      password,
      firstName,
      lastName,
      nationality,
    });
    return this.login(user);
  }
}
