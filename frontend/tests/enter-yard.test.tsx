import React from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import EnterYard,{yardDestination} from '@/components/enter-yard';
import {api,ApiError} from '@/lib/api';
import {setToken,clearToken} from '@/lib/auth';

afterEach(()=>{vi.restoreAllMocks();clearToken();});
const home={id:'mine',scene_type:'home',companion_id:'42',revision:1,mode:'private'} as const;
function setup(location:string|null=null) {
  const spaces=vi.spyOn(api.living,'spaces').mockResolvedValue([]);
  vi.spyOn(api.living,'location').mockResolvedValue(location);
  const create=vi.spyOn(api.living,'create').mockResolvedValue({...home,observed_at:1,can_undo:false,items:[]});
  const move=vi.spyOn(api.living,'setLocation').mockResolvedValue(undefined);
  return {spaces,create,move};
}

it('opens a private yard after assigning the resident and reuses the location',async()=>{
  const {spaces,create,move}=setup();
  spaces.mockResolvedValue([{...home,companion_id:'11'}]);
  expect(await yardDestination(42,()=>true)).toBe('/companions/42/scenes/home/mine');
  expect(create).toHaveBeenCalledWith('home','private',42);
  expect(move).toHaveBeenCalledWith(42,'mine');
  spaces.mockResolvedValue([home]);vi.mocked(api.living.location).mockResolvedValue('mine');
  expect(await yardDestination(42,()=>true)).toContain('mine');
  expect(create).toHaveBeenCalledTimes(1);expect(move).toHaveBeenCalledTimes(1);
});
it.each(['home','desert','forest'] as const)('reopens the selected %s without moving or creating',async type=>{
  const {spaces,create,move}=setup('selected');
  spaces.mockResolvedValue([home,{...home,id:'selected',scene_type:type}]);
  expect(await yardDestination(42,()=>true)).toBe('/companions/42/scenes/'+type+'/selected');
  spaces.mockResolvedValue([home,{...home,id:'selected',mode:'shared',companion_id:null,scene_type:type,members:[{companion_id:'42',name:null}]}]);
  expect(await yardDestination(42,()=>true)).toBe('/companions/42/scenes/'+type+'/selected');
  expect(create).not.toHaveBeenCalled();expect(move).not.toHaveBeenCalled();
});
it('avoids moving someone who lives elsewhere',async()=>{
  const {create,move}=setup('other');
  await expect(yardDestination(42,()=>true)).rejects.toThrow('住在别处');
  expect(create).not.toHaveBeenCalled();expect(move).not.toHaveBeenCalled();
});
it('resolves a concurrent creation without repeating a write',async()=>{
  const {spaces,create,move}=setup();
  spaces.mockResolvedValueOnce([]).mockResolvedValueOnce([home]);
  create.mockRejectedValue(new ApiError('exists',409,'conflict'));
  expect(await yardDestination(42,()=>true)).toContain('mine');
  expect(create).toHaveBeenCalledTimes(1);expect(move).toHaveBeenCalledTimes(1);
});
it('locks double clicks and stops on a session change',async()=>{
  setToken('session-one');
  const {create,move,spaces}=setup();
  render(<EnterYard id={42}/>);
  const enter=screen.getByRole('button',{name:'一起进小院'});
  fireEvent.click(enter);fireEvent.click(enter);setToken('session-two');
  await screen.findByText('一起进小院');
  expect(spaces).toHaveBeenCalledTimes(1);expect(create).not.toHaveBeenCalled();expect(move).not.toHaveBeenCalled();
});
