import { PartialType } from '@nestjs/swagger';
import { CreateCommunityGroupDto } from './create-community-group.dto';

export class UpdateCommunityGroupDto extends PartialType(CreateCommunityGroupDto) {}

