// Copyright (c) 2026 cdt0628@gmail.com
//
// This software is released under the MIT License.
// https://opensource.org/licenses/MIT
import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DeleteResult, Repository } from "typeorm";
import { User } from "./user.entity.js";
import { CreateUserDto } from "./create-user.dto.js";
import md5 from "md5";

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  findOne(id: number): Promise<User | null> {
    return this.userRepository.findOneBy({ id });
  }

  findAll(): Promise<User[]> {
    return this.userRepository.find();
  }

  create(createUserDto: CreateUserDto): Promise<User> {
    const user = new User();
    user.username = createUserDto.username;
    user.password = md5(createUserDto.password).toUpperCase();
    user.email = createUserDto.email;
    user.phone = createUserDto.phone;
    user.avatar = createUserDto.avatar;
    user.role = createUserDto.role;
    user.nickname = createUserDto.nickname;
    user.active = 1;

    return this.userRepository.save(user);
  }

  delete(id: number): Promise<DeleteResult> {
    return this.userRepository.delete(id);
  }

  // 根据用户名查询是否有用户
  findByUsername(username: string): Promise<User | null> {
    return this.userRepository.findOneBy({ username });
  }
}