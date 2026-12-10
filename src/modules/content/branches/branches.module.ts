import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  BranchesAdminController,
  BranchesController,
} from './branches.controller';
import { Branch, BranchSchema } from './branch.schema';
import { BranchesService } from './branches.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Branch.name, schema: BranchSchema }]),
  ],
  controllers: [BranchesController, BranchesAdminController],
  providers: [BranchesService],
})
export class BranchesModule {}
